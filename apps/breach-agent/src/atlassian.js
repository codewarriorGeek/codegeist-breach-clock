/**
 * Calls back into Atlassian with the tokens Forge forwards on each request:
 *  - the app system token (x-forge-oauth-system) for Forge storage, which holds the Breach
 *    Clock settings and incidents, and for the comment the app posts;
 *  - the invoking user's token (x-forge-oauth-user) for everything done on the user's behalf:
 *    reading the issue, the edit-permission check and the Confluence draft. So the agent can
 *    only see and change what that user can.
 * Tokens are used for the request in hand and never stored or logged.
 */

const KVS_BASE = "https://api.atlassian.com/forge/storage/kvs/v1";
const TIMEOUT_MS = 15_000;

export class AtlassianError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export function atlassianClient({ cloudId, apiBaseUrl, systemToken, userToken, fetchImpl = fetch }) {
  if (!cloudId) throw new AtlassianError("The request did not say which Atlassian site it came from", 400);
  const jiraBase = (apiBaseUrl || `https://api.atlassian.com/ex/jira/${cloudId}`).replace(/\/+$/, "");
  const confluenceBase = `https://api.atlassian.com/ex/confluence/${cloudId}`;

  async function call(url, { token, method = "GET", body, what }) {
    if (!token) throw new AtlassianError(`No token was forwarded for ${what}`, 401);
    const res = await fetchImpl(url, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res;
  }

  async function json(res, what) {
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      throw new AtlassianError(`${what} failed (${res.status})${detail ? `: ${detail}` : ""}`, res.status);
    }
    return res.status === 204 ? null : res.json();
  }

  return {
    /** Forge storage get. Missing keys come back as null. */
    async kvsGet(key) {
      const res = await call(`${KVS_BASE}/get`, { token: systemToken, method: "POST", body: { key }, what: "Forge storage" });
      if (res.status === 404) return null;
      const body = await json(res, "Reading Breach Clock data");
      return body?.value ?? null;
    },

    async kvsSet(key, value) {
      const res = await call(`${KVS_BASE}/set`, { token: systemToken, method: "POST", body: { key, value }, what: "Forge storage" });
      await json(res, "Saving Breach Clock data");
    },

    /** The issue as the invoking user sees it: { id, key, summary, description, created, status, url }. */
    async issueAsUser(issueId) {
      const res = await call(`${jiraBase}/rest/api/3/issue/${encodeURIComponent(issueId)}?fields=summary,status,created`,
        { token: userToken, what: "the issue" });
      if (res.status === 403 || res.status === 404) {
        throw new AtlassianError("The issue was not found or you do not have permission to see it", res.status);
      }
      const body = await json(res, "Reading the issue");
      const site = body.self ? body.self.split("/rest/")[0] : "";
      return {
        id: body.id, key: body.key, summary: body.fields?.summary || "",
        created: body.fields?.created || null, status: body.fields?.status?.name || "",
        url: site.startsWith("https://api.atlassian.com") ? "" : site ? `${site}/browse/${body.key}` : "",
      };
    },

    async canEdit(issueKey) {
      const res = await call(`${jiraBase}/rest/api/3/mypermissions?issueKey=${encodeURIComponent(issueKey)}&permissions=EDIT_ISSUES`,
        { token: userToken, what: "the permission check" });
      const body = await json(res, "Checking your permission on the issue");
      return Boolean(body?.permissions?.EDIT_ISSUES?.havePermission);
    },

    /** Post a comment as the app; if the app may not comment, as the user instead. */
    async comment(issueId, adf) {
      const url = `${jiraBase}/rest/api/3/issue/${encodeURIComponent(issueId)}/comment`;
      let res = await call(url, { token: systemToken, method: "POST", body: { body: adf }, what: "the comment" });
      if (res.status === 401 || res.status === 403) {
        res = await call(url, { token: userToken, method: "POST", body: { body: adf }, what: "the comment" });
      }
      await json(res, "Posting the comment");
    },

    async confluenceSpaceId(spaceKey) {
      const res = await call(`${confluenceBase}/wiki/api/v2/spaces?keys=${encodeURIComponent(spaceKey)}`,
        { token: userToken, what: "Confluence" });
      if (res.status === 403 && /not installed/i.test(await res.clone().text().catch(() => ""))) {
        throw new AtlassianError("Amanah Breach Clock is not installed in Confluence on this site, so it cannot create drafts there", 403);
      }
      const body = await json(res, `Reading Confluence space ${spaceKey}`);
      const space = body?.results?.[0];
      if (!space) throw new AtlassianError(`Confluence space ${spaceKey} was not found or you cannot see it`, 404);
      return space.id;
    },

    /** Create an unpublished Confluence draft as the user. Returns { id, url }. */
    async confluenceDraft(spaceId, title, storageBody) {
      const res = await call(`${confluenceBase}/wiki/api/v2/pages`, {
        token: userToken, method: "POST", what: "Confluence",
        body: { spaceId, status: "draft", title, body: { representation: "storage", value: storageBody } },
      });
      const page = await json(res, "Creating the Confluence draft");
      const base = page._links?.base || "";
      const path = page._links?.editui || page._links?.webui || "";
      return { id: page.id, url: `${base}${path}` };
    },
  };
}
