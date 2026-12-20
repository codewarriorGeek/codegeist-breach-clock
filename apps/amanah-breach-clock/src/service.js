/**
 * Shared backend steps used by the UI resolvers, the triggers and the Rovo agent actions.
 * Reads of incident data always go through the calling user's Jira permissions, so the
 * agent can only see breach clocks on issues the user can open.
 */
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { DEFAULT_SETTINGS, assessIncident, noticeTo, normaliseSettings, pickClock } from "./core.js";
import { buildNotice, countToComplete } from "./notice.js";
import { factsFingerprint, readiness, withAudit } from "./readiness.js";
import NOTICE_CONTENTS from "./notice-contents.json" with { type: "json" };
import { getIncident, getIncidentAnywhere, getSettingsAnywhere, putIncident } from "./store.js";
import { INTERNAL_COMMENT } from "./text.js";

/** Settings from this installation, or the Jira copy when it has none (see store.js). */
export const loadSettings = getSettingsAnywhere;

/**
 * The site's own URL for browse links. Jira's "self" links are site URLs in the Jira
 * installation, but api.atlassian.com/ex/jira/<cloudId> addresses when the call comes from the
 * Confluence installation (the MCP tools); then the base URL comes from serverInfo.
 */
const siteUrls = new Map();
export async function siteBase(self) {
  const base = self ? self.split("/rest/")[0] : "";
  if (!base || !base.includes("api.atlassian.com/ex/")) return base;
  if (!siteUrls.has(base)) {
    const r = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, { headers: { Accept: "application/json" } });
    siteUrls.set(base, r.ok ? (await r.json()).baseUrl || "" : "");
  }
  return siteUrls.get(base);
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
  const site = await siteBase(body.self);
  return {
    id: body.id, key: body.key, summary: body.fields?.summary || "",
    status: body.fields?.status?.name || "", url: site ? `${site}/browse/${body.key}` : "",
  };
}

/** Throws unless the current user may edit the issue (checked as the user). */
export async function requireEditAsUser(issueKey) {
  const r = await api.asUser().requestJira(
    route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`,
    { headers: { Accept: "application/json" } });
  if (!r.ok || !(await r.json()).permissions?.EDIT_ISSUES?.havePermission) {
    throw new Error("You need permission to edit this issue to change its Breach Clock");
  }
}

/**
 * The incident record in this installation's Forge storage, for a change. A copy read from an
 * issue property is never used as the base of a write (see store.js fromCopy).
 */
async function storedForWrite(issue) {
  const stored = await getIncident(issue.id);
  if (!stored) throw new Error(`No Breach Clock record for ${issue.key} here. Open the issue in Jira and use the Breach Clock panel.`);
  return stored;
}

/** Breach clock for an issue the user can see: { issue, settings, incident, view }. */
export async function clockForIssue(issueKeyOrId) {
  const issue = await issueAsUser(issueKeyOrId);
  const settings = await loadSettings();
  const incident = await getIncidentAnywhere(issue.id);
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
  const site = await siteBase(created.self);
  return { id: created.id, key: created.key, url: site ? `${site}/browse/${created.key}` : "" };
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
  const site = await siteBase(body.self);
  const issue = {
    id: body.id, key: body.key, summary: body.fields?.summary || "", created: body.fields?.created || null,
    description: adfText(body.fields?.description).slice(0, 20_000),
    url: site ? `${site}/browse/${body.key}` : "",
  };
  return {
    issue,
    invoker: invoker || null,
    loadSettings,
    getIncident: () => getIncident(issue.id),
    setIncident: (record) => putIncident(issue.id, record),
    canEdit: async () => {
      const r = await api.asUser().requestJira(
        route`/rest/api/3/mypermissions?issueKey=${issue.key}&permissions=EDIT_ISSUES`,
        { headers: { Accept: "application/json" } });
      if (!r.ok) return false;
      return Boolean((await r.json()).permissions?.EDIT_ISSUES?.havePermission);
    },
    createDraft: createConfluenceDraft,
    createFactTasks: () => createFactTasks({ issueKeyOrId: issue.id, by: invoker || null }),
    comment: async (adf) => {
      const r = await api.asApp().requestJira(route`/rest/api/3/issue/${issue.id}/comment`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ body: adf, properties: INTERNAL_COMMENT }),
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
export async function createNoticeDraft({ issueKeyOrId, law, audience = "regulator", by = null, requireConfirmed = false }) {
  const { issue, settings, incident: seen } = await clockForIssue(issueKeyOrId);
  if (!seen) throw new Error(`No breach clock is running on ${issue.key}`);
  await requireEditAsUser(issue.key);
  const incident = await storedForWrite(issue);
  if (requireConfirmed && !incident.confirmed) {
    throw new Error("A person must confirm the facts first (in the Breach Clock panel, or by replying to the agent's question)");
  }
  const view = assessIncident(settings, incident);
  if (!settings.noticeSpaceKey) {
    throw new Error("Set the Confluence space for notice drafts in the Breach Clock settings first");
  }
  const clock = pickClock(view, law, audience);
  const contents = NOTICE_CONTENTS[clock.packId]?.[clock.audience];
  if (!contents) throw new Error(`No notice template for ${clock.law} (${clock.audience}) yet`);
  const { title, body } = buildNotice({ view, clock, contents, settings, incident, issue });
  const { id: pageId, url } = await createConfluenceDraft(settings.noticeSpaceKey, title, body);
  const record = { pageId, title, url, by: by || null, at: new Date().toISOString(),
    fingerprint: factsFingerprint(incident, settings) };
  const fresh = (await getIncident(issue.id)) || incident;
  await putIncident(issue.id, withAudit({ ...fresh, drafts: { ...(fresh.drafts || {}), [`${clock.packId}:${clock.audience}`]: record } },
    by, `Drafted the ${clock.law} ${clock.article} ${noticeTo(clock)} (Confluence draft)`));
  const toComplete = countToComplete(body);
  await api.asUser().requestJira(route`/rest/api/3/issue/${issue.id}/comment`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ body: { type: "doc", version: 1, content: [{ type: "paragraph", content: [
      { type: "text", text: `Breach Clock drafted the ${clock.law} ${clock.article} ${noticeTo(clock)} as a Confluence draft (${toComplete} items to complete). Nothing has been sent. ` },
      { type: "text", text: "Open the draft", marks: [{ type: "link", attrs: { href: url } }] },
    ] }] }, properties: INTERNAL_COMMENT }),
  });
  return { title, url, toComplete, packId: clock.packId, audience: clock.audience };
}

/** Subtask issue type id for a project, or null. */
async function subtaskTypeId(projectKey) {
  const meta = await api.asUser().requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`,
    { headers: { Accept: "application/json" } });
  if (!meta.ok) return null;
  const types = (await meta.json()).issueTypes || [];
  return (types.find((t) => t.subtask) || {}).id || null;
}

function factTaskDescription(item) {
  const para = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
  return {
    type: "doc", version: 1,
    content: [
      para("Breach Clock needs this fact for the breach notice(s) below. Add the answer as a comment, then move this work item to Done: Breach Clock copies your latest comment into the notice drafts, with a link back here."),
      ...item.needs.map((n) => para(`${n.law} ${n.stageLabel ? `${n.stageLabel} to ${n.recipient}` : `notice to the ${n.audience === "regulator" ? "regulator" : "individuals"}`} (${n.article}), "${n.item}": the law says "${n.lawText}"`)),
      para("If the answer is not known yet, say what is known and when the rest will be. Notices can be completed in phases."),
    ],
  };
}

/**
 * Create one subtask per missing required fact, assigned to the settings' fact owner (or the
 * person asking). Skips facts that already have a task or an answer. Runs as the user.
 * Returns { created: [{ key, label }], assignee }.
 */
export async function createFactTasks({ issueKeyOrId, by }) {
  const { issue, settings, incident: seen } = await clockForIssue(issueKeyOrId);
  if (!seen) throw new Error(`No breach clock is running on ${issue.key}`);
  const incident = await storedForWrite(issue);
  const view = assessIncident(settings, incident);
  const r = readiness({ view, incident, settings });
  const todo = r.missing.filter((i) => !(incident.factTasks || {})[i.key]);
  if (todo.length === 0) return { created: [], assignee: null };
  const projectKey = issue.key.split("-")[0];
  const typeId = await subtaskTypeId(projectKey);
  if (!typeId) throw new Error(`Space ${projectKey} has no subtask work type, so fact tasks cannot be created.`);
  const assignee = settings.factOwner || by || null;
  const created = [];
  const tasks = {};
  for (const item of todo) {
    const fields = { project: { key: projectKey }, parent: { key: issue.key }, issuetype: { id: typeId },
      summary: `Fact needed: ${item.label}`.slice(0, 250), description: factTaskDescription(item) };
    let res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
      method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ fields: assignee ? { ...fields, assignee: { accountId: assignee } } : fields }),
    });
    if (!res.ok && assignee) {
      // The owner may not be assignable in this space: create it unassigned rather than not at all.
      res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ fields }),
      });
    }
    if (!res.ok) throw new Error(`Jira did not create the fact task (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const sub = await res.json();
    tasks[item.key] = { issueKey: sub.key, issueId: sub.id, assignee, at: new Date().toISOString() };
    await kvs.set(`facttask:${sub.id}`, { incidentId: issue.id, itemKey: item.key, label: item.label });
    created.push({ key: sub.key, label: item.label });
    // Record each task as soon as it exists: if this run is cut short, the next one sees it and
    // does not create it a second time.
    const sofar = (await getIncident(issue.id)) || incident;
    await putIncident(issue.id, { ...sofar, factTasks: { ...(sofar.factTasks || {}), [item.key]: tasks[item.key] } });
  }
  const fresh = (await getIncident(issue.id)) || incident;
  await putIncident(issue.id, withAudit({ ...fresh, factTasks: { ...(fresh.factTasks || {}), ...tasks } }, by,
    `Asked for ${created.length} missing fact(s): ${created.map((c) => c.key).join(", ")}`));
  return { created, assignee };
}

/** Plain text of a comment body (ADF). */
function commentText(body) {
  if (!body) return "";
  if (typeof body === "string") return body;
  const walk = (n) => (n.text ? n.text : n.type === "hardBreak" ? "\n" : (n.content || []).map(walk).join(n.type === "paragraph" ? "\n" : ""));
  return walk(body).trim();
}

/**
 * Called by the issue trigger for every update. When a fact task moves to Done, copy its latest
 * comment (not written by an app) into the incident as the answer. Returns true when handled.
 */
export async function captureFactAnswer(issueId) {
  const link = await kvs.get(`facttask:${issueId}`);
  if (!link) return false;
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}?fields=status,comment`,
    { headers: { Accept: "application/json" } });
  if (!res.ok) return true;
  const body = await res.json();
  if (body.fields?.status?.statusCategory?.key !== "done") return true;
  // Restricted comments (role or group visibility, service desk internal notes) are never copied:
  // the answer becomes visible to everyone who can see the incident.
  const comments = (body.fields?.comment?.comments || [])
    .filter((c) => c.author?.accountType !== "app" && !c.visibility && c.jsdPublic !== false);
  const last = comments[comments.length - 1];
  const value = last ? commentText(last.body).slice(0, 2000) : "";
  const incident = await getIncident(link.incidentId);
  if (!incident || !value) return true;
  if (incident.answers?.[link.itemKey]?.value === value) return true;
  const site = await siteBase(body.self);
  const answer = { value, by: last.author?.accountId || null, at: last.created || new Date().toISOString(),
    sourceKey: body.key, sourceUrl: site ? `${site}/browse/${body.key}` : null };
  await putIncident(link.incidentId, withAudit({ ...incident, answers: { ...(incident.answers || {}), [link.itemKey]: answer } },
    answer.by, `Fact provided in ${body.key}: ${link.label}`));
  return true;
}
