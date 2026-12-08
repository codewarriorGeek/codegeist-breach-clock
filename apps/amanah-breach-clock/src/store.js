/**
 * Storage for the settings and the incident records.
 *
 * Forge KVS is the source of truth. Each Forge installation has its own KVS, and an app installed
 * in both Jira and Confluence on one site has two installations. Atlassian's external MCP gateway
 * runs the MCP tools in the Confluence installation (tested on 8 Dec 2026), whose KVS is empty.
 * So every write also keeps a read-only copy in Jira, which both installations can read:
 *
 *   settings          -> Jira app property "breach-clock-settings" (only this app can read it)
 *   incident records  -> issue property "breach-clock" on the incident's own issue (only people
 *                        who can see the issue can read it; indexed for JQL by the
 *                        jira:entityProperty module "breach-clock-index")
 *
 * Copies are best effort: a failed copy is logged and never fails the write itself. Reads use
 * the copy only when the local KVS has nothing (getSettingsAnywhere, getIncidentAnywhere).
 */
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { DEFAULT_SETTINGS, normaliseSettings } from "./core.js";

export const SETTINGS_PROPERTY = "breach-clock-settings";
export const INCIDENT_PROPERTY = "breach-clock";
const PROPERTY_MAX = 30_000; // Jira's limit is 32 KB per property value
const ANSWER_MAX = 400;

const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };

async function putJson(path, value, what) {
  try {
    const res = await api.asApp().requestJira(path, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(value) });
    if (!res.ok) console.warn(`Breach Clock: copying ${what} to Jira failed (${res.status})`);
    return res.ok;
  } catch (e) {
    console.warn(`Breach Clock: copying ${what} to Jira failed: ${e.message}`);
    return false;
  }
}

async function getJson(path) {
  const res = await api.asApp().requestJira(path, { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Jira property read failed (${res.status})`);
  const body = await res.json();
  const value = body?.value ?? null;
  // Forge app properties come back as a JSON string; issue properties as JSON.
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value;
}

// ---- settings ----

/** Settings from this installation's KVS, or null. */
export async function getStoredSettings() {
  return (await kvs.get("settings")) || null;
}

/** Save the settings and copy them to the Jira app property. Returns the normalised settings. */
export async function saveSettingsRecord(raw) {
  const settings = normaliseSettings(raw);
  await kvs.set("settings", settings);
  if (JSON.stringify(settings).length <= PROPERTY_MAX) {
    await putJson(route`/rest/forge/1/app/properties/${SETTINGS_PROPERTY}`, settings, "the settings");
  } else {
    console.warn("Breach Clock: settings too large to copy to Jira; MCP tools in Confluence will not see them");
  }
  return settings;
}

/** Settings from KVS, else from the Jira copy, else the defaults. Used by every reader. */
export async function getSettingsAnywhere() {
  const saved = await getStoredSettings();
  if (saved) return normaliseSettings(saved);
  try {
    const copy = await getJson(route`/rest/forge/1/app/properties/${SETTINGS_PROPERTY}`);
    if (copy) return normaliseSettings(copy);
  } catch (e) {
    console.warn(`Breach Clock: reading the settings copy failed: ${e.message}`);
  }
  return { ...DEFAULT_SETTINGS };
}

// ---- incident records ----

/**
 * The part of an incident record copied to the issue property: everything the clocks need,
 * without the audit trail and reminder bookkeeping, with long answers shortened, and an
 * "active" flag for JQL. Stays under Jira's property size limit.
 */
export function incidentCopy(record) {
  const { audit, reminded, ...rest } = record;
  const copy = { ...rest, active: "yes" };
  if (copy.answers) {
    copy.answers = Object.fromEntries(Object.entries(copy.answers).map(([k, a]) =>
      [k, { ...a, value: String(a?.value ?? "").slice(0, ANSWER_MAX) }]));
  }
  if (JSON.stringify(copy).length > PROPERTY_MAX) delete copy.answers;
  if (JSON.stringify(copy).length > PROPERTY_MAX) delete copy.drafts;
  return copy;
}

/** The record without the copy-only fields. */
function fromCopy(copy) {
  if (!copy) return null;
  const { active, ...record } = copy;
  return record;
}

export async function getIncident(issueId) {
  return (await kvs.get(`incident:${issueId}`)) || null;
}

/** Save an incident record and copy it to the issue property. */
export async function putIncident(issueId, record) {
  await kvs.set(`incident:${issueId}`, record);
  await putJson(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`, incidentCopy(record),
    `the incident record of issue ${issueId}`);
  return record;
}

/** Remove an incident record and its copy. */
export async function deleteIncident(issueId) {
  await kvs.delete(`incident:${issueId}`);
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`,
      { method: "DELETE" });
    if (!res.ok && res.status !== 404) console.warn(`Breach Clock: removing the copy on ${issueId} failed (${res.status})`);
  } catch (e) {
    console.warn(`Breach Clock: removing the copy on ${issueId} failed: ${e.message}`);
  }
}

/** Incident record from KVS, else from the issue property copy, else null. */
export async function getIncidentAnywhere(issueId) {
  const stored = await getIncident(issueId);
  if (stored) return stored;
  try {
    return fromCopy(await getJson(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`));
  } catch (e) {
    console.warn(`Breach Clock: reading the incident copy on ${issueId} failed: ${e.message}`);
    return null;
  }
}

/**
 * Open breach clocks from the issue property copies, as the user (so only issues they can see):
 * [{ issue: { id, key, summary }, incident }]. Used when this installation's KVS has none.
 */
export async function incidentsFromCopies(limit = 100) {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ jql: `issue.property[${INCIDENT_PROPERTY}].active = "yes" AND statusCategory != Done`,
      fields: ["summary"], properties: [INCIDENT_PROPERTY], maxResults: limit }),
  });
  if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
  return ((await res.json()).issues || [])
    .map((i) => ({ issue: { id: i.id, key: i.key, summary: i.fields?.summary || "" },
      incident: fromCopy(i.properties?.[INCIDENT_PROPERTY]) }))
    .filter((r) => r.incident);
}
