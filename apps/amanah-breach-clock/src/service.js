/**
 * Shared backend steps used by the UI resolvers, the triggers and the Rovo agent actions.
 * Reads of incident data always go through the calling user's Jira permissions, so the
 * agent can only see breach clocks on issues the user can open.
 */
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { DEFAULT_SETTINGS, assessIncident, normaliseSettings } from "./core.js";
import { buildNotice, countToComplete } from "./notice.js";
import NOTICE_CONTENTS from "./notice-contents.json" with { type: "json" };

export async function loadSettings() {
  const saved = await kvs.get("settings");
  return saved ? normaliseSettings(saved) : { ...DEFAULT_SETTINGS };
}

/**
 * The issue as the current user sees it, or an error if they cannot open it.
 * Returns { id, key, summary, url }.
 */
export async function issueAsUser(issueKeyOrId) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKeyOrId}?fields=summary,status`,
    { headers: { Accept: "application/json" } },
  );
  if (res.status === 404 || res.status === 403) {
    throw new Error(`Issue ${issueKeyOrId} was not found or you do not have permission to see it`);
  }
  if (!res.ok) throw new Error(`Could not read issue ${issueKeyOrId} (${res.status})`);
  const body = await res.json();
  const site = body.self ? body.self.split("/rest/")[0] : "";
  return {
    id: body.id, key: body.key, summary: body.fields?.summary || "",
    status: body.fields?.status?.name || "", url: site ? `${site}/browse/${body.key}` : "",
  };
}

/** Breach clock for an issue the user can see: { issue, settings, incident, view }. */
export async function clockForIssue(issueKeyOrId) {
  const issue = await issueAsUser(issueKeyOrId);
  const settings = await loadSettings();
  const incident = await kvs.get(`incident:${issue.id}`);
  return { issue, settings, incident: incident || null,
    view: incident ? assessIncident(settings, incident) : null };
}

/** Pick the clock a notice is for. `law` may be a pack id ("eu-gdpr") or a name ("EU GDPR"). */
export function pickClock(view, law, audience = "regulator") {
  const want = String(law || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const matches = view.clocks.filter((c) => c.audience === audience && (
    !want || c.packId.replace(/-/g, "") === want || c.law.toLowerCase().replace(/[^a-z0-9]/g, "") === want));
  if (matches.length === 0) {
    const options = [...new Set(view.clocks.map((c) => c.law))].join(", ");
    throw new Error(`No ${audience} clock for "${law}" on this issue. Laws with clocks: ${options || "none"}`);
  }
  // With no law named, take the soonest fixed deadline that is not yet marked notified.
  return matches.find((c) => c.deadlineUtc && c.state !== "notified") || matches[0];
}

async function spaceIdFor(spaceKey) {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`,
    { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Could not read Confluence space ${spaceKey} (${res.status})`);
  const body = await res.json();
  const space = body.results?.[0];
  if (!space) throw new Error(`Confluence space ${spaceKey} was not found or you cannot see it`);
  return space.id;
}

/**
 * Create the notice as a Confluence DRAFT (status "draft": nobody else sees it until a person
 * publishes it), record it on the incident and post a short comment on the issue.
 * Returns { title, url, toComplete, packId, audience }.
 */
export async function createNoticeDraft({ issueKeyOrId, law, audience = "regulator" }) {
  const { issue, settings, incident, view } = await clockForIssue(issueKeyOrId);
  if (!incident) throw new Error(`No breach clock is running on ${issue.key}`);
  if (!settings.noticeSpaceKey) {
    throw new Error("Set the Confluence space for notice drafts in the Breach Clock settings first");
  }
  const clock = pickClock(view, law, audience);
  const contents = NOTICE_CONTENTS[clock.packId]?.[clock.audience];
  if (!contents) throw new Error(`No notice template for ${clock.law} (${clock.audience}) yet`);
  const { title, body } = buildNotice({ view, clock, contents, settings, incident, issue });
  const spaceId = await spaceIdFor(settings.noticeSpaceKey);
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ spaceId, status: "draft", title,
      body: { representation: "storage", value: body } }),
  });
  if (!res.ok) throw new Error(`Confluence did not accept the draft (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const page = await res.json();
  const base = page._links?.base || "";
  const url = page._links?.editui ? `${base}${page._links.editui}` : `${base}${page._links?.webui || ""}`;
  const record = { pageId: page.id, title, url, by: null, at: new Date().toISOString() };
  const key = `incident:${issue.id}`;
  const fresh = (await kvs.get(key)) || incident;
  await kvs.set(key, { ...fresh, drafts: { ...(fresh.drafts || {}), [`${clock.packId}:${clock.audience}`]: record } });
  const toComplete = countToComplete(body);
  await api.asUser().requestJira(route`/rest/api/3/issue/${issue.id}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [
      { type: "text", text: `Breach Clock drafted the ${clock.law} ${clock.article} notice to the ${clock.audience === "regulator" ? "regulator" : "individuals"} as a Confluence draft (${toComplete} items to complete). Nothing has been sent. ` },
      { type: "text", text: "Open the draft", marks: [{ type: "link", attrs: { href: url } }] },
    ] }] } }),
  });
  return { title, url, toComplete, packId: clock.packId, audience: clock.audience };
}
