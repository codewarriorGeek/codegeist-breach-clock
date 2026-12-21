/**
 * Backend resolvers for the Breach Clock issue panel and the admin settings page.
 *
 * Storage (Forge KVS, app-owned):
 *   "settings"            the org's markets, controller country, time zone and Data Map
 *   "incident:<issueId>"  { personalData, systemIds, awareAt, startedBy, startedAt,
 *                           auto, confirmed, done: { "<pack>:<audience>": { by, at } },
 *                           reminded: ["<pack>:<audience>:<stage>"],
 *                           systemsSnapshot (the ticked systems as confirmed), lawsSeen and
 *                           lawsSeenAt (to notice a settings change), closedNotice }
 *   "privacy-check"       { at, reported, closed, ..., failed? } last closed-account check (privacy.js)
 *   "settings:log"        the last 50 settings saves: { at, by, via, fields } (names, no values)
 *
 * Clocks start either from the issue panel or automatically when an issue gets the incident
 * label (default "privacy-incident"); see onIssueEvent.
 */
import Resolver from "@forge/resolver";
import api, { privacy, route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import {
  COUNTRIES, DEFAULT_SETTINGS, DEMO_INCIDENTS, DEMO_SETTINGS, REGIME_CHOICES, assessIncident, noticeTo, demoIncidentRecord, autoIncident, hasIncidentLabel,
  lawsInScope, normaliseSettings, snapshotSystems, stampScope, startCommentText, utcToZoned, zonedToUtc,
} from "./core.js";
import {
  callInTeam, captureFactAnswer, createConfluenceDraft, createFactTasks, createIssueAsUser, createNoticeDraft,
  incidentResponseTeam, issueAsUser,
} from "./service.js";
import { buildRegister, registerRows } from "./register.js";
import { callList } from "./teams.js";
import {
  appendSettingsLog, deleteIncident, getIncident, getSettingsAnywhere, getSettingsLog, getStoredSettings, putIncident,
  resetRecord, saveSettingsLog, saveSettingsRecord,
} from "./store.js";
import { changedFields, closedCheck, logEntry, recordScopeChanges, runReminders, touchesScope } from "./watch.js";
import { drillScore, filingMargin, readiness, staleDrafts, withAudit } from "./readiness.js";
import { applyRegimeFacts } from "./regime-facts.js";
import { verifyHistory } from "./history.js";
import { approvalState, approve, requireApprovalToFile } from "./approvals.js";
import { CHECK_EVERY_MS, RETRY_AFTER_MS, reportAndEraseClosedAccounts } from "./privacy.js";
import { INTERNAL_COMMENT } from "./text.js";

const resolver = new Resolver();

/** The history check, not "complete" when older entries were dropped to keep the record small. */
function historyVerdict(incident) {
  const v = verifyHistory(incident.audit || []);
  const dropped = incident.auditDropped || 0;
  return { ...v, dropped, complete: v.complete && dropped === 0 };
}

/** Everything the panel and sidebar render for one incident. */
function incidentModel(settings, incident) {
  if (!incident) return { incident: null, view: null, aware: null, readiness: null, stale: [], drill: null };
  const view = assessIncident(settings, incident);
  for (const c of view.clocks) {
    if (c.notified) c.margin = filingMargin(c, c.notified.at);
  }
  return {
    incident, view,
    aware: utcToZoned(incident.awareAt, settings.timeZone),
    readiness: readiness({ view, incident, settings }),
    history: historyVerdict(incident),
    approvals: Object.fromEntries(Object.keys(incident.drafts || {}).map((k) => [k, approvalState(incident, settings, k)])),
    requireApproval: Boolean(settings.requireApproval),
    stale: staleDrafts(incident, settings),
    drill: incident.drill ? drillScore({ view, incident, settings }) : null,
  };
}
const ADMIN_MODULE = "breach-clock-settings";
const DEMO_RACE_MS = 3 * 60_000;
const BACKUP_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const loadSettings = getSettingsAnywhere;

const ACCEPT_JSON = { headers: { Accept: "application/json" } };
const EDIT_DENIED = "You need permission to edit this issue to change its Breach Clock";
const VIEW_DENIED = "This issue was not found or you do not have permission to see it";

/*
 * Authorisation. Every resolver asks Jira, as the calling user, for that user's own permission
 * before it does anything, and the request is written out in the resolver's own body:
 *
 *   settings resolvers  /rest/api/3/mypermissions?permissions=ADMINISTER
 *   issue resolvers     /rest/api/3/mypermissions?issueId=<id>&permissions=EDIT_ISSUES (or BROWSE_PROJECTS)
 *
 * The answer is judged by the three functions below. The request is repeated in each resolver on
 * purpose: Atlassian's Forge security scanner (FSRT) follows a shared helper only for the first
 * resolver that calls it, and reports later resolvers as unauthorised although they make the
 * same check. With the request in the resolver body the check is plain to a reader and to the
 * scanner alike. A resolver without these two lines must not be added.
 */

/**
 * Settings are read and written only from the admin page, and only by a Jira administrator.
 * The module key alone is not relied on: `res` is the caller's own ADMINISTER permission, asked
 * as the user on every call.
 */
async function adminOnly(context, res) {
  if (context.moduleKey !== ADMIN_MODULE) {
    throw new Error("Settings can only be changed from the Jira admin page");
  }
  if (!res.ok) throw new Error(`Permission check failed (${res.status})`);
  if (!(await res.json()).permissions?.ADMINISTER?.havePermission) {
    throw new Error("Only a Jira administrator can change the Breach Clock settings");
  }
}

/**
 * `res` is the caller's own permission on the issue, asked as the user by issue ID. The record
 * is stored under the same ID, so the permission checked and the record touched cannot differ.
 */
async function issuePermission(res, permission, message) {
  if (res.status === 404 || res.status === 403 || res.status === 400) throw new Error(message);
  if (!res.ok) throw new Error(`Permission check failed (${res.status})`);
  const body = await res.json();
  if (!body.permissions?.[permission]?.havePermission) throw new Error(message);
}

/** The viewer must be able to edit the issue to start or change its clocks. */
const editorOnly = (res) => issuePermission(res, "EDIT_ISSUES", EDIT_DENIED);

/** The viewer must be able to see the issue to read its clocks. */
const viewerOnly = (res) => issuePermission(res, "BROWSE_PROJECTS", VIEW_DENIED);

function issueFrom(context) {
  const issue = context.extension?.issue;
  if (!issue?.id || !issue?.key || !/^\d{1,20}$/.test(String(issue.id))) throw new Error("No issue in context");
  return issue;
}

/** What the issue screens need from the settings; contact details and owners stay with admins. */
function panelSettings(s) {
  return { timeZone: s.timeZone, incidentLabel: s.incidentLabel, markets: s.markets, regimes: s.regimes,
    systems: s.systems.map(({ id, name, region, categories }) => ({ id, name, region, categories })) };
}

/** The newest settings saves for the admin page, newest first. */
async function recentSettingsLog() {
  return (await getSettingsLog()).slice(-10).reverse();
}

/** What the watch functions need from Forge and Jira (see watch.js). */
function watchIO() {
  return {
    listIncidents: allIncidents,
    getIncident,
    putIncident,
    postComment,
    getRaw: (issueId) => kvs.get(`incident:${issueId}`),
    setRaw: (issueId, record) => kvs.set(`incident:${issueId}`, record),
  };
}

/**
 * Every settings save goes through here: the save itself, one line in the settings change log
 * (who, when, which settings; never their values) and, when the markets, the controller country,
 * the Data Map or the reporting duties changed, a history entry and a comment on each incident
 * whose laws changed with them (see watch.js). Logging never fails the save.
 */
async function saveSettingsLogged(raw, context, via) {
  const before = await loadSettings();
  const settings = await saveSettingsRecord(raw);
  let scope = { changed: 0, recorded: 0, later: 0 };
  try {
    const fields = changedFields(before, settings);
    if (fields.length) {
      await appendSettingsLog(logEntry({ at: new Date().toISOString(), by: context.accountId, via, fields }));
      if (touchesScope(fields)) scope = await recordScopeChanges(watchIO(), { before, after: settings, by: context.accountId });
    }
  } catch (e) {
    console.error(`Breach Clock: the settings change was saved but not fully recorded: ${e.message}`);
  }
  return { settings, scope };
}

resolver.define("getSettings", async ({ context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  return { settings: await loadSettings(), countries: COUNTRIES, regimes: REGIME_CHOICES, demo: DEMO_SETTINGS,
    log: await recentSettingsLog() };
});

resolver.define("saveSettings", async ({ payload, context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  const { settings, scope } = await saveSettingsLogged(payload.settings, context, "settings");
  return { settings, scope, log: await recentSettingsLog() };
});

/**
 * True when the saved settings are the organisation's own (not empty, not the demo company), so
 * the demo must not replace them without an explicit yes.
 */
function hasOwnSettings(stored) {
  if (!stored) return false;
  const ids = (list) => JSON.stringify([...(list || [])].map((x) => x.id || x).sort());
  const set = (stored.systems || []).length > 0 || (stored.markets || []).length > 0 || (stored.regimes || []).length > 0
    || Boolean(stored.noticeSpaceKey || stored.factOwner || stored.requireApproval)
    || Boolean(stored.dpoContact && stored.dpoContact !== DEMO_SETTINGS.dpoContact);
  // The untouched demo company (as judge mode leaves it) is not the site's own configuration.
  const demo = ids(stored.systems) === ids(DEMO_SETTINGS.systems) && ids(stored.markets) === ids(DEMO_SETTINGS.markets)
    && (stored.regimes || []).every((r) => DEMO_SETTINGS.regimes.includes(r))
    && stored.controllerCountry === DEMO_SETTINGS.controllerCountry && !stored.requireApproval
    && (!stored.dpoContact || stored.dpoContact === DEMO_SETTINGS.dpoContact);
  return set && !demo;
}

/** Before the demo replaces settings: refuse without `replace`, and keep a backup. */
async function guardDemo(payload) {
  const stored = await getStoredSettings();
  if (!hasOwnSettings(stored)) return stored;
  if (payload?.replace !== true) {
    throw new Error("REPLACE_SETTINGS: this site already has its own Breach Clock settings. The demo would replace the markets, the controller country and the Data Map.");
  }
  await kvs.set("settings:backup", { at: new Date().toISOString(), settings: stored });
  return stored;
}

resolver.define("loadDemoScenario", async ({ payload, context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  await guardDemo(payload);
  const { settings, scope } = await saveSettingsLogged(DEMO_SETTINGS, context, "demo");
  return { settings, scope, log: await recentSettingsLog() };
});

resolver.define("getIncident", async ({ context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=BROWSE_PROJECTS`, ACCEPT_JSON);
  await viewerOnly(perm);
  const settings = await loadSettings();
  const incident = await getIncident(issue.id);
  return { settings: panelSettings(settings), ...incidentModel(settings, incident || null) };
});

resolver.define("saveIncident", async ({ payload, context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const settings = await loadSettings();
  const previous = await getIncident(issue.id);
  // A system ticked at an earlier confirmation stays tickable after it left the Data Map.
  const recorded = Array.isArray(previous?.systemsSnapshot) ? previous.systemsSnapshot : [];
  const known = new Set([...settings.systems.map((s) => s.id), ...recorded.map((s) => s.id)]);
  const systemIds = [...new Set((payload.systemIds || []).filter((id) => known.has(id)))];
  const awareAt = zonedToUtc(payload.awareDate, payload.awareTime, settings.timeZone);
  if (awareAt.getTime() > Date.now() + 5 * 60_000) {
    throw new Error("The time of awareness cannot be in the future");
  }
  const now = new Date().toISOString();
  let incident = {
    personalData: Boolean(payload.personalData),
    systemIds,
    // The ticked systems as they are now: later Data Map edits do not change this incident.
    systemsSnapshot: snapshotSystems(settings, systemIds, recorded),
    awareAt: awareAt.toISOString(),
    startedBy: context.accountId,
    startedAt: now,
    auto: false,
    confirmed: true,
    confirmedBy: context.accountId,
    confirmedAt: now,
    confirmedVia: "panel",
  };
  if (previous?.auto) {
    incident.auto = true;
    incident.autoStartedAt = previous.startedAt;
    incident.startedAt = previous.startedAt;
  }
  // Keep what was already recorded: notices sent, drafts, answers, fact tasks, drill, history.
  for (const k of ["done", "drafts", "answers", "factTasks", "audit", "auditDropped", "drill", "regimes", "affected", "closedNotice"]) {
    if (previous?.[k]) incident[k] = previous[k];
  }
  // Keep the record of reminders already posted unless the awareness time moved.
  if (previous?.reminded && previous.awareAt === incident.awareAt) incident.reminded = previous.reminded;
  incident = stampScope(settings, incident);
  // When confirming changes the laws in scope (other systems ticked), the history says so.
  const lawsWere = Array.isArray(previous?.lawsSeen) ? previous.lawsSeen : previous ? lawsInScope(assessIncident(settings, previous)) : null;
  const lawsNote = lawsWere && JSON.stringify(lawsWere) !== JSON.stringify(incident.lawsSeen)
    ? `; laws in scope were ${lawsWere.join(", ") || "none"}; now ${incident.lawsSeen.join(", ") || "none"}` : "";
  incident = withAudit(incident, context.accountId, previous
    ? `Facts confirmed in the panel: ${systemIds.length} system(s), aware ${incident.awareAt.slice(0, 16).replace("T", " ")} UTC${incident.personalData ? "" : ", no personal data"}${lawsNote}`
    : "Clock started in the panel");
  incident = await putIncident(issue.id, incident);
  return incidentModel(settings, incident);
});

/** Record (or undo) that a notice was sent: who and when. Stops reminders for that clock. */
resolver.define("markNotified", async ({ payload, context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const incident = await getIncident(issue.id);
  if (!incident) throw new Error("No breach clock on this issue");
  const clockKey = `${payload.packId}:${payload.audience}`;
  const done = { ...(incident.done || {}) };
  const settings = await loadSettings();
  const clock = assessIncident(settings, incident).clocks.find((c) => c.packId === payload.packId && c.audience === payload.audience);
  if (payload.undo ? !done[clockKey] : !clock) throw new Error("There is no such notice on this issue");
  const what = clock ? noticeTo(clock) : `notice to the ${payload.audience === "regulator" ? "regulator" : "individuals"}`;
  let next;
  if (payload.undo) {
    delete done[clockKey];
    next = withAudit({ ...incident, done }, context.accountId, `Undid "filed" for the ${clock?.law || payload.packId} ${what}`);
  } else {
    requireApprovalToFile(incident, settings, clockKey);
    const at = new Date().toISOString();
    done[clockKey] = { by: context.accountId, at };
    const margin = clock ? filingMargin(clock, at) : null;
    next = withAudit({ ...incident, done }, context.accountId,
      `Filed the ${clock?.law || payload.packId} ${what}${margin ? `, ${margin.label}` : ""}`);
    if (clock) {
      const head = verifyHistory(next.audit).head;
      await postComment(issue.id, `Breach Clock: the ${clock.law} ${clock.article} ${what} was recorded as filed${
        margin ? `, ${margin.label} (deadline ${clock.deadlineLocal})` : ""}. Reminders for it have stopped.${
        head ? ` History hash: ${head.slice(0, 16)}.` : ""}`);
    }
  }
  await putIncident(issue.id, next);
  return incidentModel(settings, next);
});

/**
 * Record, for one reporting duty from the organisation profile, whether the incident is
 * reportable under it and when it was classified or determined; and the number of people
 * affected. Undecided stays fail safe (the clocks run, counted from awareness).
 */
resolver.define("saveRegimeFacts", async ({ payload, context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const incident = await getIncident(issue.id);
  if (!incident) throw new Error("No breach clock on this issue");
  const settings = await loadSettings();
  const next = await applyRegimeFacts(incident, payload, settings, context.accountId);
  await putIncident(issue.id, next);
  return incidentModel(settings, next);
});

/** Create one subtask per missing required fact (see service.createFactTasks). */
resolver.define("createFactTasks", async ({ context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const r = await createFactTasks({ issueKeyOrId: issue.id, by: context.accountId });
  const settings = await loadSettings();
  return { ...incidentModel(settings, await getIncident(issue.id)), tasksCreated: r.created };
});

/**
 * The response team for this incident from the Teamwork Graph, as the viewer: the owner of each
 * affected system, the owner's teams and their members.
 */
resolver.define("getResponseTeam", async ({ context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=BROWSE_PROJECTS`, ACCEPT_JSON);
  await viewerOnly(perm);
  const team = await incidentResponseTeam(issue.id);
  // The number the button shows is the number the comment would mention: each person once.
  return { ...team, toCall: callList(team, context.accountId).length };
});

/** Post one comment that mentions the response team and names the soonest deadline. */
resolver.define("callInTeam", async ({ context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const called = await callInTeam({ issueKeyOrId: issue.id, by: context.accountId });
  const settings = await loadSettings();
  return { ...incidentModel(settings, await getIncident(issue.id)), called };
});

/**
 * Breach register (GDPR Art. 33(5)): an unpublished Confluence draft listing every incident the
 * admin can see in Jira, notified or not, with facts, duties, filings and the history check.
 */
resolver.define("createRegister", async ({ context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  const settings = await loadSettings();
  if (!settings.noticeSpaceKey) throw new Error("Enter a Confluence space key for notice drafts first, and save");
  // Records kept only for their history after a reset hold no clock and are left out.
  // Newest first, so a very long list keeps the recent incidents; what is left out is stated.
  const all = (await allIncidents()).filter((r) => !r.incident?.reset)
    .sort((a, b) => String(b.incident.awareAt || "").localeCompare(String(a.incident.awareAt || "")));
  const stored = all.slice(0, REGISTER_MAX);
  const items = [];
  let hidden = 0;
  let failed = 0;
  for (let i = 0; i < stored.length; i += 10) {
    const batch = await Promise.all(stored.slice(i, i + 10).map(async ({ issueId, incident }) => {
      try { return { issue: await issueAsUser(issueId), incident }; } catch (e) {
        return { missing: /not found or you do not have permission/.test(e.message) ? "hidden" : "failed" };
      }
    }));
    for (const b of batch) {
      if (b.missing === "hidden") hidden += 1;
      else if (b.missing) failed += 1;
      else items.push({ ...b, view: assessIncident(settings, b.incident) });
    }
  }
  if (failed) throw new Error(`Jira could not be read for ${failed} incident(s), so the register would be incomplete. Try again in a minute.`);
  const { rows, drills } = registerRows(items);
  const page = buildRegister({ rows, drills, hidden, older: all.length - stored.length, disclaimer: items[0]?.view.disclaimer || "Engineering aid, not legal advice." });
  const draft = await createConfluenceDraft(settings.noticeSpaceKey, page.title, page.body);
  return { url: draft.url, count: page.count, drills, hidden };
});
const REGISTER_MAX = 200;

/**
 * Reset the clock so it can be started again. The facts are cleared, but the history is kept
 * and gets a "reset" entry, and a comment on the issue records it with the latest history hash:
 * a reset can be seen afterwards, in the app and in Jira.
 */
resolver.define("resetIncident", async ({ context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const incident = await getIncident(issue.id);
  if (!incident) return { incident: null, view: null };
  const filed = Object.keys(incident.done || {}).length;
  const was = `it counted from ${String(incident.awareAt || "an unknown time").slice(0, 16).replace("T", " ")} UTC, ${filed} notice(s) were recorded as filed`;
  const audit = await resetRecord(issue.id, { at: new Date().toISOString(), by: context.accountId, what: `Clock reset in the panel (${was})` });
  const head = audit[audit.length - 1].hash;
  await postComment(issue.id, `Breach Clock: the clock on this work item was reset by a person in the panel. Before the reset ${was}. The history is kept (${audit.length} entries) and continues if a clock is started again. History hash: ${head.slice(0, 16)}.`);
  return { incident: null, view: null };
});

/** Projects the admin can pick for demo incidents (as the user, so only ones they can see). */
resolver.define("listProjects", async ({ context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=50&orderBy=name`,
    { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Could not list projects (${res.status})`);
  return (await res.json()).values.map((p) => ({ key: p.key, name: p.name }));
});

/**
 * Judge mode: load the demo settings, then create the six demo incidents in a project the
 * admin picks, with clocks already running in every state. Issues are created as the admin.
 */
resolver.define("createDemoIncidents", async ({ payload, context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  const projectKey = String(payload.projectKey || "").trim();
  if (!projectKey) throw new Error("Pick a project for the demo incidents");
  const stored = (await guardDemo(payload)) || {};
  const { settings } = await saveSettingsLogged({ ...DEMO_SETTINGS, ...stored,
    markets: DEMO_SETTINGS.markets, controllerCountry: DEMO_SETTINGS.controllerCountry,
    // Keep an owner already chosen for a demo system; otherwise the person running judge mode
    // owns it, so the response team (Teamwork Graph) has someone to start from.
    systems: DEMO_SETTINGS.systems.map((s) => ({ ...s,
      owner: (stored.systems || []).find((x) => x.id === s.id)?.owner || context.accountId })),
    regimes: [...new Set([...(stored.regimes || []), ...DEMO_SETTINGS.regimes])] }, context, "judge-mode");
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
    // One honest first history entry, so the tamper check is visible on every demo incident.
    const record = demoIncidentRecord(d, now);
    if (record.confirmed) record.systemsSnapshot = snapshotSystems(settings, record.systemIds);
    await putIncident(issue.id, withAudit(stampScope(settings, record, now), context.accountId,
      "Demo incident created by Judge mode with fictional data (clocks and filings are preset)", now));
    created.push(issue.key);
  }
  return { settings, created, log: await recentSettingsLog() };
});

/**
 * Practice drill: one fictional incident with the clock starting now, unconfirmed, so the team
 * runs the whole response (confirm facts, draft, gather facts, file) against a real deadline.
 * The panel scores it out of 100 from its own timestamps.
 */
resolver.define("startDrill", async ({ payload, context }) => {
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);
  await adminOnly(context, perm);
  const projectKey = String(payload.projectKey || "").trim();
  if (!projectKey) throw new Error("Pick a project for the drill");
  let settings = await loadSettings();
  if (settings.systems.length === 0 && settings.markets.length === 0 && (settings.regimes || []).length === 0) {
    settings = (await saveSettingsLogged(DEMO_SETTINGS, context, "drill")).settings;
  }
  const created = await createIssueAsUser(projectKey, {
    summary: "Practice drill: customer statements emailed to the wrong client",
    labels: ["breach-clock-drill"],
    description: { type: "doc", version: 1, content: [
      "PRACTICE DRILL. Fictional incident, nothing happened. The clock started when this work item was created.",
      "Run the response as if it were real: confirm the facts (Breach Clock panel, or assign the Breach Clock agent), draft the notices, create fact tasks and answer them, then mark each notice filed.",
      "Breach Clock scores the drill out of 100 in the panel: speed of confirming facts and drafting, facts gathered, and filing before the deadline.",
    ].map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })) },
  });
  const issue = await api.asUser().requestJira(route`/rest/api/3/issue/${created.key}?fields=created`,
    { headers: { Accept: "application/json" } });
  const body = issue.ok ? await issue.json() : null;
  const now = new Date();
  const record = withAudit(stampScope(settings, { ...autoIncident(body?.fields?.created || now.toISOString(), now), drill: true, startedVia: "drill" }, now),
    context.accountId, "Practice drill started");
  await putIncident(created.id || body?.id, record); // always the numeric ID the panel reads by
  return { settings, created: created.key, url: created.url, log: await recentSettingsLog() };
});

/** Four-eyes: a second person approves the current draft of one notice. */
resolver.define("approveDraft", async ({ payload, context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  const incident = await getIncident(issue.id);
  if (!incident) throw new Error("No breach clock on this issue");
  const settings = await loadSettings();
  const key = `${payload.packId}:${payload.audience}`;
  const clock = assessIncident(settings, incident).clocks.find((c) => c.packId === payload.packId && c.audience === payload.audience);
  if (!clock) throw new Error("There is no such notice on this issue");
  const next = withAudit(approve(incident, settings, key, context.accountId), context.accountId,
    `Approved the draft of the ${clock.law} ${noticeTo(clock)} (four-eyes)`);
  await putIncident(issue.id, next);
  return incidentModel(settings, next);
});

resolver.define("draftNotice", async ({ payload, context }) => {
  const issue = issueFrom(context);
  const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueId=${issue.id}&permissions=EDIT_ISSUES`, ACCEPT_JSON);
  await editorOnly(perm);
  return createNoticeDraft({ issueKeyOrId: issue.id, law: payload.packId, audience: payload.audience, by: context.accountId });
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
  if (event.eventType === "avi:jira:deleted:issue") {
    // The issue is gone: remove its record, its Jira copy and any fact-task link.
    await deleteIncident(issueId);
    await kvs.delete(`facttask:${issueId}`);
    return;
  }
  if (await captureFactAnswer(issueId)) return;
  const settings = await loadSettings();
  if (settings.systems.length === 0 && settings.markets.length === 0 && (settings.regimes || []).length === 0) return;
  const existing = await getIncident(issueId);
  if (existing) {
    await noteIfClosed(issueId, existing, event, settings);
    return;
  }
  const { labels, created } = await issueLabelsAndCreated(event);
  if (!hasIncidentLabel(labels, settings)) return;
  // Demo incidents get their own record right after the app creates them; never race them. Only
  // for the first minutes of an issue's life, so the demo label cannot keep a real incident
  // without a clock: the next change to the issue starts it.
  if (labels.includes("breach-clock-demo") && created && Date.now() - new Date(created).getTime() < DEMO_RACE_MS) return;
  if (await getIncident(issueId)) return; // started meanwhile (panel, agent)

  const incident = withAudit(stampScope(settings, autoIncident(created)), null, `Clock started automatically by the "${settings.incidentLabel}" label`);
  await putIncident(issueId, incident);
  console.log(`Breach Clock: clock started automatically on issue ${issueId}`);
  const view = assessIncident(settings, incident);
  await postComment(issueId, startCommentText(view, settings));
}

async function postComment(issueId, text) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body: adf(text), properties: INTERNAL_COMMENT }),
  });
  if (!res.ok) console.error(`Breach Clock comment failed on ${issueId}: ${res.status}`);
  return res.ok;
}

/**
 * Issue status category key ("new", "indeterminate", "done"), or null if the app cannot read the
 * issue (deleted, or the app lost access: Jira answers 404 or 403 for both).
 */
async function statusCategory(issueId) {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}?fields=status`,
    { headers: { Accept: "application/json" } });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new Error(`Could not read issue ${issueId} (${res.status})`);
  const body = await res.json();
  return body.fields?.status?.statusCategory?.key || "new";
}

/**
 * An existing incident's work item changed: if it is now closed while a fixed deadline is not
 * recorded as filed, say so once (comment and history entry, see watch.closedCheck). The status
 * comes from the event when it carries one; Jira is asked only when the record could need it.
 */
async function noteIfClosed(issueId, incident, event, settings) {
  if (event.eventType !== "avi:jira:updated:issue") return;
  try {
    let category = event.issue?.fields?.status?.statusCategory?.key || null;
    if (!category) {
      const open = assessIncident(settings, incident).clocks.some((c) => c.deadlineUtc && c.state !== "notified");
      if (!open && !incident.closedNotice) return;
      category = await statusCategory(issueId);
    }
    if (category) await closedCheck(watchIO(), issueId, incident, { settings, category });
  } catch (e) {
    console.error(`Breach Clock: closed check failed for issue ${issueId}: ${e.message}`);
  }
}

/**
 * Hourly scheduled trigger: the weekly closed-account check first (so a long reminder run cannot
 * starve it), then one pass over every incident (watch.runReminders): reminders now due, keyed on
 * fixed deadlines not recorded as filed and not on the work item's status, the one-time note on a
 * work item closed with such a deadline, and the history entry for a settings change that changed
 * an incident's laws. An issue the app cannot read is counted and skipped, never deleted: records
 * are removed when Jira reports the issue deleted (onIssueEvent). One failing issue does not stop
 * the others.
 */
export async function onSchedule() {
  await accountCheck();
  const settings = await loadSettings();
  let last = null;
  // The newest save that could change an incident's laws names who made the change found below.
  try { last = (await getSettingsLog()).filter((e) => touchesScope(e.fields)).at(-1) || null; } catch { /* the entry is then unsigned */ }
  const r = await runReminders({ ...watchIO(), settings, statusCategory, lastSettingsChange: last });
  console.log(`Breach Clock reminders: ${r.checked} incidents checked, ${r.posted} comments posted`
    + `${r.closedNotices ? `, ${r.closedNotices} closed with notices not filed` : ""}`
    + `${r.scopeChanges ? `, ${r.scopeChanges} changed by a settings save` : ""}`
    + `${r.unreadable ? `, ${r.unreadable} not readable` : ""}`);
}

/** Every stored incident record: [{ issueId, incident }]. */
async function allIncidents() {
  const out = [];
  let cursor;
  do {
    let q = kvs.query().where("key", WhereConditions.beginsWith("incident:")).limit(50);
    if (cursor) q = q.cursor(cursor);
    const page = await q.getMany();
    for (const { key, value } of page.results) out.push({ issueId: key.slice("incident:".length), incident: value });
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

/**
 * Once per reporting cycle: report stored account IDs to Atlassian and erase closed accounts
 * (see privacy.js). A failed report is retried after a day, not every hour.
 */
async function accountCheck() {
  let last = null;
  try {
    const backup = await kvs.get("settings:backup");
    if (backup?.at && Date.now() - new Date(backup.at).getTime() > BACKUP_KEEP_MS) await kvs.delete("settings:backup");
  } catch { /* next hour */ }
  try {
    last = await kvs.get("privacy-check");
    const wait = last?.failed ? RETRY_AFTER_MS : CHECK_EVERY_MS;
    if (last?.at && Date.now() - new Date(last.at).getTime() < wait) return;
    const r = await reportAndEraseClosedAccounts({
      listIncidents: allIncidents,
      saveIncident: putIncident,
      getIncident,
      saveRaw: (issueId, record) => kvs.set(`incident:${issueId}`, record),
      getSettings: getStoredSettings,
      saveSettings: saveSettingsRecord,
      getSettingsLog,
      saveSettingsLog,
      report: (accounts) => privacy.reportPersonalData(accounts),
      now: new Date(),
    });
    await kvs.set("privacy-check", { at: new Date().toISOString(), ...r });
    console.log(`Breach Clock account check: ${r.reported} accounts reported, ${r.closed} closed, ` +
      `${r.incidentsChanged} incidents and ${r.settingsChanged ? "the" : "no"} settings changed`);
  } catch (e) {
    const why = e?.message || (e?.status ? `HTTP ${e.status}` : String(e));
    console.error(`Breach Clock account check failed: ${why}`);
    try { await kvs.set("privacy-check", { ...(last || {}), at: new Date().toISOString(), failed: why }); } catch { /* next hour */ }
  }
}
