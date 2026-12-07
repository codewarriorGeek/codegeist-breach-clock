/**
 * Rovo agent actions. Each runs as the user who is chatting, so it can only reach issues
 * and Confluence spaces that user can open. The agent gets deadlines only from these
 * actions; the legal logic stays in the engine.
 */
import api, { route } from "@forge/api";
import { WhereConditions, kvs } from "@forge/kvs";
import { assessIncident, boardText, clockFactsText } from "./core.js";
import { clockForIssue, createNoticeDraft, loadSettings, responseIO } from "./service.js";
import { confirmResponse, startResponse } from "./respond.js";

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
      stored.push(...page.results.map((r) => ({ id: r.key.slice(9), incident: r.value })));
      cursor = page.nextCursor;
    } while (cursor && stored.length < 500);
    if (stored.length === 0) return boardText([]);
    // One JQL search as the user: only issues they can see come back, and resolved ones drop out.
    const ids = stored.map((s) => s.id).join(",");
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ jql: `id in (${ids}) AND statusCategory != Done`, fields: ["summary", "status"], maxResults: 100 }),
    });
    if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
    const visible = new Map((await res.json()).issues.map((i) => [i.id, i]));
    const rows = stored.filter((s) => visible.has(s.id)).map((s) => {
      const i = visible.get(s.id);
      return { issue: { key: i.key, summary: i.fields.summary }, incident: s.incident,
        view: assessIncident(settings, s.incident) };
    });
    return boardText(rows);
  });
}

/** CREATE: draft the notice as a Confluence draft page. Never sends anything. */
export function draftBreachNotice(payload) {
  return safe(async () => {
    const r = await createNoticeDraft({ issueKeyOrId: issueKeyFrom(payload), law: payload.law,
      audience: payload.audience === "individuals" ? "individuals" : "regulator" });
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
