/**
 * Shared backend steps used by the UI resolvers, the triggers and the Rovo agent actions.
 * Reads of incident data always go through the calling user's Jira permissions, so the
 * agent can only see breach clocks on issues the user can open.
 */
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { DEFAULT_SETTINGS, assessIncident, normaliseSettings, pickClock } from "./core.js";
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

async function spaceIdFor(spaceKey) {
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`,
    { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Could not read Confluence space ${spaceKey} (${res.status})`);
  const body = await res.json();
  const space = body.results?.[0];
  if (!space) throw new Error(`Confluence space ${spaceKey} was not found or you cannot see it`);
  return space.id;
}

/** Create an unpublished Confluence draft as the user. Returns { id, url }. */
export async function createConfluenceDraft(spaceKey, title, storageBody) {
  const spaceId = await spaceIdFor(spaceKey);
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ spaceId, status: "draft", title,
      body: { representation: "storage", value: storageBody } }),
  });
  if (!res.ok) throw new Error(`Confluence did not accept the draft (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const page = await res.json();
  const base = page._links?.base || "";
  const url = page._links?.editui ? `${base}${page._links.editui}` : `${base}${page._links?.webui || ""}`;
  return { id: page.id, url };
}

/**
 * Create a Jira issue as the user in a space (project) they can create issues in. Picks the
 * "Task" type when there is one. Returns { key, url }.
 */
export async function createIssueAsUser(projectKey, fields) {
  const key = String(projectKey || "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,49}$/.test(key)) throw new Error(`"${projectKey}" is not a Jira space key (for example PRIV).`);
  const meta = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${key}/issuetypes`,
    { headers: { Accept: "application/json" } });
  if (meta.status === 404 || meta.status === 403) throw new Error(`Space ${key} was not found or you cannot create work items in it.`);
  if (!meta.ok) throw new Error(`Could not read space ${key} (${meta.status})`);
  const types = ((await meta.json()).issueTypes || []).filter((t) => !t.subtask);
  const type = types.find((t) => t.name === "Task") || types[0];
  if (!type) throw new Error(`Space ${key} has no work type that can be created here.`);
  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { project: { key }, issuetype: { id: type.id }, ...fields } }),
  });
  if (!res.ok) throw new Error(`Jira did not create the work item (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const created = await res.json();
  const site = created.self ? created.self.split("/rest/")[0] : "";
  return { key: created.key, url: site ? `${site}/browse/${created.key}` : "" };
}

/** Plain text of an Atlassian Document Format value (for name matching only). */
function adfText(node) {
  if (!node) return "";
  if (typeof node === "string") return node;
  if (node.text) return node.text;
  return (node.content || []).map(adfText).join(node.type === "paragraph" ? "\n" : " ");
}

/**
 * The Atlassian calls the agent's incident response needs (see respond.js), bound to one issue
 * the user can see. Reads and drafts run as the user; the team comment is posted as the app.
 */
export async function responseIO(issueKeyOrId, invoker) {
  const res = await api.asUser().requestJira(
    route`/rest/api/3/issue/${issueKeyOrId}?fields=summary,status,created,description`,
    { headers: { Accept: "application/json" } },
  );
  if (res.status === 404 || res.status === 403) {
    throw new Error(`Issue ${issueKeyOrId} was not found or you do not have permission to see it`);
  }
  if (!res.ok) throw new Error(`Could not read issue ${issueKeyOrId} (${res.status})`);
  const body = await res.json();
  const site = body.self ? body.self.split("/rest/")[0] : "";
  const issue = {
    id: body.id, key: body.key, summary: body.fields?.summary || "", created: body.fields?.created || null,
    description: adfText(body.fields?.description).slice(0, 20_000),
    url: site ? `${site}/browse/${body.key}` : "",
  };
  const key = `incident:${issue.id}`;
  return {
    issue,
    invoker: invoker || null,
    loadSettings,
    getIncident: async () => (await kvs.get(key)) || null,
    setIncident: (record) => kvs.set(key, record),
    canEdit: async () => {
      const r = await api.asUser().requestJira(
        route`/rest/api/3/mypermissions?issueKey=${issue.key}&permissions=EDIT_ISSUES`,
        { headers: { Accept: "application/json" } });
      if (!r.ok) return false;
      return Boolean((await r.json()).permissions?.EDIT_ISSUES?.havePermission);
    },
    createDraft: createConfluenceDraft,
    comment: async (adf) => {
      const r = await api.asApp().requestJira(route`/rest/api/3/issue/${issue.id}/comment`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ body: adf }),
      });
      return r.ok;
    },
  };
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
  const { id: pageId, url } = await createConfluenceDraft(settings.noticeSpaceKey, title, body);
  const record = { pageId, title, url, by: null, at: new Date().toISOString() };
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
