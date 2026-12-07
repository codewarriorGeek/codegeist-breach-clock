/**
 * Backend resolvers for the Breach Clock issue panel and the admin settings page.
 *
 * Storage (Forge KVS, app-owned):
 *   "settings"            the org's markets, controller country, time zone and Data Map
 *   "incident:<issueId>"  { personalData, systemIds, awareAt, startedBy, startedAt,
 *                           auto, confirmed, done: { "<pack>:<audience>": { by, at } },
 *                           reminded: ["<pack>:<audience>:<stage>"] }
 *
 * Clocks start either from the issue panel or automatically when an issue gets the incident
 * label (default "privacy-incident"); see onIssueEvent.
 */
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import {
  COUNTRIES, DEFAULT_SETTINGS, DEMO_INCIDENTS, DEMO_SETTINGS, assessIncident, demoIncidentRecord, autoIncident, hasIncidentLabel,
  normaliseSettings, remindersDue, startCommentText, utcToZoned, zonedToUtc,
} from "./core.js";
import { createNoticeDraft } from "./service.js";

const resolver = new Resolver();
const ADMIN_MODULE = "breach-clock-settings";

async function loadSettings() {
  const saved = await kvs.get("settings");
  return saved ? normaliseSettings(saved) : { ...DEFAULT_SETTINGS };
}

/** Settings writes are only accepted from the admin page, which Jira shows to admins only. */
function requireAdminModule(context) {
  if (context.moduleKey !== ADMIN_MODULE) {
    throw new Error("Settings can only be changed from the Jira admin page");
  }
}

/** The viewer must be able to edit the issue to start or change its clocks. */
async function requireEditPermission(issueKey) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`,
    { headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new Error(`Permission check failed (${res.status})`);
  const body = await res.json();
  if (!body.permissions?.EDIT_ISSUES?.havePermission) {
    throw new Error("You need permission to edit this issue to change its Breach Clock");
  }
}

function issueFrom(context) {
  const issue = context.extension?.issue;
  if (!issue?.id || !issue?.key) throw new Error("No issue in context");
  return issue;
}

resolver.define("getSettings", async () => ({
  settings: await loadSettings(),
  countries: COUNTRIES,
  demo: DEMO_SETTINGS,
}));

resolver.define("saveSettings", async ({ payload, context }) => {
  requireAdminModule(context);
  const settings = normaliseSettings(payload.settings);
  await kvs.set("settings", settings);
  return { settings };
});

resolver.define("loadDemoScenario", async ({ context }) => {
  requireAdminModule(context);
  const settings = normaliseSettings(DEMO_SETTINGS);
  await kvs.set("settings", settings);
  return { settings };
});

resolver.define("getIncident", async ({ context }) => {
  const issue = issueFrom(context);
  const settings = await loadSettings();
  const incident = await kvs.get(`incident:${issue.id}`);
  return {
    settings,
    incident: incident || null,
    view: incident ? assessIncident(settings, incident) : null,
    aware: incident ? utcToZoned(incident.awareAt, settings.timeZone) : null,
  };
});

resolver.define("saveIncident", async ({ payload, context }) => {
  const issue = issueFrom(context);
  await requireEditPermission(issue.key);
  const settings = await loadSettings();
  const known = new Set(settings.systems.map((s) => s.id));
  const systemIds = (payload.systemIds || []).filter((id) => known.has(id));
  const awareAt = zonedToUtc(payload.awareDate, payload.awareTime, settings.timeZone);
  if (awareAt.getTime() > Date.now() + 5 * 60_000) {
    throw new Error("The time of awareness cannot be in the future");
  }
  const incident = {
    personalData: Boolean(payload.personalData),
    systemIds,
    awareAt: awareAt.toISOString(),
    startedBy: context.accountId,
    startedAt: new Date().toISOString(),
    auto: false,
    confirmed: true,
  };
  const previous = await kvs.get(`incident:${issue.id}`);
  if (previous?.auto) {
    incident.auto = true;
    incident.autoStartedAt = previous.startedAt;
  }
  if (previous?.done) incident.done = previous.done;
  // Keep the record of reminders already posted unless the awareness time moved.
  if (previous?.reminded && previous.awareAt === incident.awareAt) incident.reminded = previous.reminded;
  await kvs.set(`incident:${issue.id}`, incident);
  return { incident, view: assessIncident(settings, incident),
    aware: utcToZoned(incident.awareAt, settings.timeZone) };
});

/** Record (or undo) that a notice was sent: who and when. Stops reminders for that clock. */
resolver.define("markNotified", async ({ payload, context }) => {
  const issue = issueFrom(context);
  await requireEditPermission(issue.key);
  const key = `incident:${issue.id}`;
  const incident = await kvs.get(key);
  if (!incident) throw new Error("No breach clock on this issue");
  const clockKey = `${payload.packId}:${payload.audience}`;
  const done = { ...(incident.done || {}) };
  if (payload.undo) delete done[clockKey];
  else done[clockKey] = { by: context.accountId, at: new Date().toISOString() };
  const next = { ...incident, done };
  await kvs.set(key, next);
  const settings = await loadSettings();
  return { incident: next, view: assessIncident(settings, next),
    aware: utcToZoned(next.awareAt, settings.timeZone) };
});

resolver.define("resetIncident", async ({ context }) => {
  const issue = issueFrom(context);
  await requireEditPermission(issue.key);
  await kvs.delete(`incident:${issue.id}`);
  return { incident: null, view: null };
});

/** Projects the admin can pick for demo incidents (as the user, so only ones they can see). */
resolver.define("listProjects", async ({ context }) => {
  requireAdminModule(context);
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`,
    { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Could not list projects (${res.status})`);
  return (await res.json()).values.map((p) => ({ key: p.key, name: p.name }));
});

/**
 * Judge mode: load the demo settings, then create the five demo incidents in a project the
 * admin picks, with clocks already running in every state. Issues are created as the admin.
 */
resolver.define("createDemoIncidents", async ({ payload, context }) => {
  requireAdminModule(context);
  const projectKey = String(payload.projectKey || "").trim();
  if (!projectKey) throw new Error("Pick a project for the demo incidents");
  const settings = normaliseSettings({ ...DEMO_SETTINGS, ...(await kvs.get("settings") || {}),
    markets: DEMO_SETTINGS.markets, controllerCountry: DEMO_SETTINGS.controllerCountry,
    systems: DEMO_SETTINGS.systems });
  await kvs.set("settings", settings);
  const meta = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
    { headers: { Accept: "application/json" } });
  if (!meta.ok) throw new Error(`Cannot create issues in ${projectKey} (${meta.status})`);
  const types = (await meta.json()).issueTypes || [];
  const type = types.find((t) => !t.subtask && /incident/i.test(t.name))
    || types.find((t) => !t.subtask && /task/i.test(t.name)) || types.find((t) => !t.subtask);
  if (!type) throw new Error(`No usable issue type in ${projectKey}`);
  const created = [];
  const now = new Date();
  for (const d of DEMO_INCIDENTS) {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ fields: {
        project: { key: projectKey }, issuetype: { id: type.id }, summary: d.summary,
        labels: d.personalData ? [settings.incidentLabel, "breach-clock-demo"] : ["breach-clock-demo"],
        description: { type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: d.description }] }] },
      } }),
    });
    if (!res.ok) throw new Error(`Creating a demo issue failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const issue = await res.json();
    await kvs.set(`incident:${issue.id}`, demoIncidentRecord(d, now));
    created.push(issue.key);
  }
  return { settings, created };
});

resolver.define("draftNotice", async ({ payload, context }) => {
  const issue = issueFrom(context);
  await requireEditPermission(issue.key);
  return createNoticeDraft({ issueKeyOrId: issue.id, law: payload.packId, audience: payload.audience });
});

export const handler = resolver.getDefinitions();

export {
  checkTransfer, confirmBreachFacts, draftBreachNotice, getBreachClock, getDataMap,
  lawsForSystemAction, listBreachClocks, openPrivacyReview, reportPrivacyIncident,
  startBreachResponse,
} from "./agent.js";

/** Atlassian Document Format body: one paragraph per line of text. */
function adf(text) {
  return {
    type: "doc", version: 1,
    content: text.split("\n").map((line) => ({ type: "paragraph", content: [{ type: "text", text: line }] })),
  };
}

async function issueLabelsAndCreated(event) {
  const fields = event.issue?.fields;
  if (fields && Array.isArray(fields.labels) && fields.created) {
    return { labels: fields.labels, created: fields.created };
  }
  const res = await api.asApp().requestJira(
    route`/rest/api/3/issue/${event.issue.id}?fields=labels,created`,
    { headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new Error(`Could not read issue ${event.issue.id} (${res.status})`);
  const body = await res.json();
  return { labels: body.fields.labels || [], created: body.fields.created };
}

/**
 * Trigger for issue created / updated. When the issue has the incident label and no clock yet,
 * start the clocks (fail safe, see autoIncident) and post one comment. Never runs twice for an
 * issue: an existing record, auto or manual, is left alone.
 */
export async function onIssueEvent(event) {
  const issueId = event.issue?.id;
  if (!issueId) return;
  const settings = await loadSettings();
  if (settings.systems.length === 0 && settings.markets.length === 0) return;
  const key = `incident:${issueId}`;
  if (await kvs.get(key)) return;
  const { labels, created } = await issueLabelsAndCreated(event);
  if (!hasIncidentLabel(labels, settings)) return;

  const incident = autoIncident(created);
  await kvs.set(key, incident);
  const view = assessIncident(settings, incident);
  await postComment(issueId, startCommentText(view, settings));
}

async function postComment(issueId, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body: adf(text) }),
  });
  if (!res.ok) console.error(`Breach Clock comment failed on ${issueId}: ${res.status}`);
  return res.ok;
}

/** Issue status category key ("new", "indeterminate", "done"), or null if the issue is gone. */
async function statusCategory(issueId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}?fields=status`,
    { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not read issue ${issueId} (${res.status})`);
  const body = await res.json();
  return body.fields?.status?.statusCategory?.key || "new";
}

/**
 * Hourly scheduled trigger: post the reminders now due on every open incident. Resolved
 * issues are skipped; deleted issues have their record removed. One failing issue does not
 * stop the others.
 */
export async function onSchedule() {
  const settings = await loadSettings();
  let cursor;
  let checked = 0;
  let posted = 0;
  do {
    let q = kvs.query().where("key", WhereConditions.beginsWith("incident:")).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const { key, value: incident } of page.results) {
      const issueId = key.slice("incident:".length);
      try {
        checked += 1;
        const view = assessIncident(settings, incident);
        const due = remindersDue(view, incident);
        if (due.posts.length === 0) continue;
        const category = await statusCategory(issueId);
        if (category === null) { await kvs.delete(key); continue; }
        if (category === "done") continue;
        for (const p of due.posts) if (await postComment(issueId, p.text)) posted += 1;
        await kvs.set(key, { ...incident, reminded: [...(incident.reminded || []), ...due.sent] });
      } catch (e) {
        console.error(`Breach Clock reminder check failed for issue ${issueId}: ${e.message}`);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  console.log(`Breach Clock reminders: ${checked} incidents checked, ${posted} comments posted`);
}
