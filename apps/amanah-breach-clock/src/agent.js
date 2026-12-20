/**
 * Rovo agent actions. Each runs as the user who is chatting, so it can only reach issues
 * and Confluence spaces that user can open. The agent gets deadlines only from these
 * actions; the legal logic stays in the engine.
 */
import api, { route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import { assessIncident, boardText, clockFactsText } from "./core.js";
import { clockForIssue, createIssueAsUser, createNoticeDraft, loadSettings, responseIO } from "./service.js";
import {
  checkDataTransfer, dataMapText, incidentFields, lawsForSystem, privacyReviewFields,
} from "./mcp.js";
import { confirmResponse, startResponse } from "./respond.js";
import { INCIDENT_PROPERTY, incidentsFromCopies } from "./store.js";

function issueKeyFrom(payload) {
  const key = payload.issueKey || payload.context?.jira?.issueKey;
  if (!key) throw new Error("Which issue? Give an issue key such as KAN-2.");
  return String(key).trim().toUpperCase();
}

async function safe(fn) {
  try {
    return await fn();
  } catch (e) {
    return `Breach Clock could not do this: ${e.message}`;
  }
}

/** GET: laws, reasons, clocks and deadlines for one issue. */
export function getBreachClock(payload) {
  return safe(async () => {
    const { issue, incident, view } = await clockForIssue(issueKeyFrom(payload));
    return clockFactsText(issue, incident, view);
  });
}

/** Rows with their clock views; a record the engine cannot read is skipped, not fatal for the list. */
function withViews(settings, rows) {
  const out = [];
  for (const r of rows) {
    try {
      out.push({ ...r, view: assessIncident(settings, r.incident) });
    } catch (e) {
      console.warn(`Breach Clock: skipped an unreadable record in the list (${e.message})`);
    }
  }
  return out;
}

/** GET: every open breach clock on issues the user can see, soonest deadline first. */
export function listBreachClocks() {
  return safe(async () => {
    const settings = await loadSettings();
    const stored = [];
    let cursor;
    do {
      let q = kvs.query().where("key", WhereConditions.beginsWith("incident:")).limit(50);
      if (cursor) q = q.cursor(cursor);
      const page = await q.getMany();
      stored.push(...page.results.filter((r) => !r.value?.reset).map((r) => ({ id: r.key.slice(9), incident: r.value })));
      cursor = page.nextCursor;
    } while (cursor && stored.length < 500);
    if (stored.length === 0) {
      // No records in this installation (the MCP gateway runs tools in the Confluence one):
      // use the copies on the issues, found with JQL as the user (see store.js).
      const rows = await incidentsFromCopies();
      return boardText(withViews(settings, rows));
    }
    // Which of them may this user see, and which are still open? Asked as the user through the
    // indexed copy on each issue, never as a list of IDs: Jira fails a whole "id in (...)" search
    // when one of the issues is deleted or hidden from the user.
    const byId = new Map(stored.map((s) => [s.id, s.incident]));
    const rows = [];
    let token;
    for (let page = 0; page < 5; page += 1) {
      const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ jql: `issue.property[${INCIDENT_PROPERTY}].active = "yes" AND statusCategory != Done`,
          fields: ["summary", "status"], maxResults: 100, ...(token ? { nextPageToken: token } : {}) }),
      });
      if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
      const body = await res.json();
      for (const i of body.issues || []) {
        if (byId.has(i.id)) rows.push({ issue: { key: i.key, summary: i.fields.summary }, incident: byId.get(i.id) });
      }
      token = body.nextPageToken;
      if (!token) break;
    }
    return boardText(withViews(settings, rows));
  });
}

/** CREATE: draft the notice as a Confluence draft page. Never sends anything. */
export function draftBreachNotice(payload, context) {
  return safe(async () => {
    const r = await createNoticeDraft({ issueKeyOrId: issueKeyFrom(payload), law: payload.law,
      audience: payload.audience === "individuals" ? "individuals" : "regulator", requireConfirmed: true,
      by: invokerFrom(payload, context) });
    return `Created a Confluence DRAFT "${r.title}" with ${r.toComplete} items marked [To complete]. It is not published and nothing was sent to any regulator or person. Link: ${r.url}`;
  });
}

function invokerFrom(payload, context) {
  return context?.principal?.accountId || payload?.context?.accountId || payload?.context?.principal?.accountId || null;
}

/**
 * UPDATE, step 1 of the incident response (assignment, workflow trigger or "handle this"):
 * start the clock fail-safe if needed, show the laws, ask a person to confirm the facts.
 */
export function startBreachResponse(payload, context) {
  return safe(async () => {
    const io = await responseIO(issueKeyFrom(payload), invokerFrom(payload, context));
    return (await startResponse(io)).text;
  });
}

/** UPDATE, step 2: apply the person's reply, draft the notices, post the team comment. */
export function confirmBreachFacts(payload, context) {
  return safe(async () => {
    const io = await responseIO(issueKeyFrom(payload), invokerFrom(payload, context));
    return (await confirmResponse(io, String(payload.reply ?? ""))).text;
  });
}

// ---- MCP tools (rovo:mcp). Also usable by Rovo agents. ----

function flag(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  return !/^(false|no|0|off)$/i.test(String(value).trim());
}

function transferInput(payload) {
  return { from: payload.from, to: payload.to, purpose: payload.purpose,
    personalData: flag(payload.personalData, true), pseudonymised: flag(payload.pseudonymised, false) };
}

/** GET: may personal data move from these systems or regions to that region or country? */
export function checkTransfer(payload) {
  return safe(async () => checkDataTransfer(await loadSettings(), transferInput(payload)).text);
}

/** GET: which laws apply to a system or region, why, and the breach deadlines they set. */
export function lawsForSystemAction(payload) {
  return safe(async () => lawsForSystem(await loadSettings(), { system: payload.system }));
}

/** GET: the Data Map (systems, regions, data categories, markets). */
export function getDataMap() {
  return safe(async () => dataMapText(await loadSettings()));
}

/** CREATE: a privacy review ticket for the privacy team, with the transfer check attached. */
export function openPrivacyReview(payload) {
  return safe(async () => {
    const settings = await loadSettings();
    const check = payload.from && payload.to ? checkDataTransfer(settings, transferInput(payload)) : null;
    const created = await createIssueAsUser(payload.projectKey, privacyReviewFields({
      summary: payload.summary || payload.purpose || "data flow", details: payload.details, check }));
    return `Opened ${created.key} for the privacy team${created.url ? `: ${created.url}` : ""}. ${
      check ? `It includes the transfer check (result: ${check.status}). ` : ""}A person decides; nothing was approved automatically.`;
  });
}

/** CREATE: report a possible personal-data incident; the incident label starts the clock. */
export function reportPrivacyIncident(payload) {
  return safe(async () => {
    const settings = await loadSettings();
    const created = await createIssueAsUser(payload.projectKey, incidentFields(settings,
      { summary: payload.summary, details: payload.details }));
    return `Reported ${created.key}${created.url ? ` (${created.url})` : ""} with the "${settings.incidentLabel}" label, so Breach Clock starts the notification clocks fail-safe. A person confirms the facts in Jira before any notice is drafted.`;
  });
}
