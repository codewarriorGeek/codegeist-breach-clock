/**
 * Backend resolvers for the Breach Clock issue panel and the admin settings page.
 *
 * Storage (Forge KVS, app-owned):
 *   "settings"            the org's markets, controller country, time zone and Data Map
 *   "incident:<issueId>"  { personalData, systemIds, awareAt, startedBy, startedAt,
 *                           auto, confirmed }
 *
 * Clocks start either from the issue panel or automatically when an issue gets the incident
 * label (default "privacy-incident"); see onIssueEvent.
 */
import Resolver from "@forge/resolver";
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import {
  COUNTRIES, DEFAULT_SETTINGS, DEMO_SETTINGS, assessIncident, autoIncident, hasIncidentLabel,
  normaliseSettings, startCommentText, utcToZoned, zonedToUtc,
} from "./core.js";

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
  await kvs.set(`incident:${issue.id}`, incident);
  return { incident, view: assessIncident(settings, incident),
    aware: utcToZoned(incident.awareAt, settings.timeZone) };
});

resolver.define("resetIncident", async ({ context }) => {
  const issue = issueFrom(context);
  await requireEditPermission(issue.key);
  await kvs.delete(`incident:${issue.id}`);
  return { incident: null, view: null };
});

export const handler = resolver.getDefinitions();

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
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body: adf(startCommentText(view, settings)) }),
  });
  if (!res.ok) console.error(`Breach Clock comment failed on ${issueId}: ${res.status}`);
}
