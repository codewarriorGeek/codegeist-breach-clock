/**
 * Storage for the settings and the incident records.
 *
 * Forge KVS is the source of truth. Each Forge installation has its own KVS, and an app installed
 * in both Jira and Confluence on one site has two installations. Atlassian's external MCP gateway
 * runs the MCP tools in the Confluence installation (tested on 8 Dec 2026), whose KVS is empty.
 * So every write also keeps a copy in Jira (for reading only by the app), which both installations can read:
 *
 *   settings          -> Jira app property "breach-clock-settings" (only this app can read it)
 *   incident records  -> issue property "breach-clock" on the incident's own issue (only people
 *                        who can see the issue can read it; indexed for JQL by the
 *                        jira:entityProperty module "breach-clock-index")
 *
 * Copies are best effort: a failed copy is logged and never fails the write itself. Reads use
 * the copy only when the local KVS has nothing (getSettingsAnywhere, getIncidentAnywhere). The
 * issue copy has no account IDs, and because issue editors can write issue properties, a copy is
 * validated on read (fromCopy) and never written back to KVS.
 */
import api, { route } from "@forge/api";
import { kvs } from "@forge/kvs";
import { isKnownRegion } from "@amanah/engine";
import { DEFAULT_SETTINGS, assessIncident, normaliseSettings } from "./core.js";
import { chained, continueChain } from "./history.js";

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
  // Record when each reporting duty was first ticked (kept while it stays ticked).
  const before = (await kvs.get("settings")) || {};
  const now = new Date().toISOString();
  const since = Object.fromEntries((raw?.regimes || []).map((id) => [id,
    (before.regimes || []).includes(id) && before.regimesSince?.[id] ? before.regimesSince[id] : now]));
  const settings = normaliseSettings({ ...raw, regimesSince: since });
  await kvs.set("settings", settings);
  if (JSON.stringify(settings).length <= PROPERTY_MAX) {
    await putJson(route`/rest/forge/1/app/properties/${SETTINGS_PROPERTY}`, settings, "the settings");
  } else {
    console.warn("Breach Clock: settings too large to copy to Jira; MCP tools in Confluence will not see them");
  }
  return settings;
}

/**
 * Settings change log: the last SETTINGS_LOG_MAX saves, each { at, by, via, fields }. `fields`
 * holds the names of the settings that changed, never their values. Kept in this installation's
 * storage only; the account IDs are reported and erased like every other one (privacy.js).
 */
export const SETTINGS_LOG_KEY = "settings:log";
export const SETTINGS_LOG_MAX = 50;

export async function getSettingsLog() {
  const log = await kvs.get(SETTINGS_LOG_KEY);
  return Array.isArray(log) ? log : [];
}

export async function saveSettingsLog(log) {
  await kvs.set(SETTINGS_LOG_KEY, (Array.isArray(log) ? log : []).slice(-SETTINGS_LOG_MAX));
}

export async function appendSettingsLog(entry) {
  const log = [...(await getSettingsLog()), entry].slice(-SETTINGS_LOG_MAX);
  await kvs.set(SETTINGS_LOG_KEY, log);
  return log;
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
const ACCOUNT_ID_KEYS = new Set(["by", "startedBy", "confirmedBy", "assignee"]);

/** A copy of a value without account IDs, at any depth (the issue copy is visible to issue viewers). */
function withoutAccountIds(v) {
  if (Array.isArray(v)) return v.map(withoutAccountIds);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !ACCOUNT_ID_KEYS.has(k)).map(([k, x]) => [k, withoutAccountIds(x)]));
}

export function incidentCopy(record, next = null) {
  const { audit, reminded, lawsSeen, lawsSeenAt, closedNotice, ...rest } = record;
  const copy = { ...withoutAccountIds(rest), active: "yes" };
  // Indexed for JQL (breachClockNextDue): the soonest open fixed deadline, e.g.
  //   breachClockNextDue <= 1d ORDER BY breachClockNextDue
  if (next) {
    copy.nextDue = next.due;
    copy.nextNotice = next.what;
  }
  if (copy.answers) {
    copy.answers = Object.fromEntries(Object.entries(copy.answers).map(([k, a]) =>
      [k, { ...a, value: String(a?.value ?? "").slice(0, ANSWER_MAX) }]));
  }
  if (JSON.stringify(copy).length > PROPERTY_MAX) delete copy.answers;
  if (JSON.stringify(copy).length > PROPERTY_MAX) delete copy.drafts;
  return copy;
}

/** A link in a copy must be a plain https URL on an Atlassian site, with no spaces or line breaks. */
function isAtlassianUrl(v) {
  if (typeof v !== "string" || v.length > 500 || /\s/.test(v)) return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && /^[a-z0-9-]+\.atlassian\.net$/i.test(u.hostname) && !u.username && !u.password;
  } catch { return false; }
}
/** Only a strict UTC ISO timestamp counts as a time: nothing else can ride along in the field. */
const isTime = (v) => typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,3})?)?Z$/.test(v) && !Number.isNaN(Date.parse(v));
const short = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

/**
 * The record from an issue property copy, checked field by field. Anyone who can edit an issue
 * can write its properties, so the copy is treated as untrusted: a malformed copy is ignored,
 * unknown fields are dropped and links must point to an Atlassian site. Copies are only read
 * for display; they are never written back to Forge storage.
 */
export function fromCopy(copy) {
  if (!copy || typeof copy !== "object" || Array.isArray(copy)) return null;
  if (typeof copy.personalData !== "boolean" || !isTime(copy.awareAt)) return null;
  // An awareness time in the future would push every deadline out: never believed from a copy.
  if (Date.parse(copy.awareAt) > Date.now() + 5 * 60_000) return null;
  if (!Array.isArray(copy.systemIds) || copy.systemIds.length > 200
    || !copy.systemIds.every((x) => typeof x === "string" && x.length <= 100)) return null;
  const r = { personalData: copy.personalData, awareAt: copy.awareAt, systemIds: copy.systemIds,
    auto: Boolean(copy.auto), confirmed: Boolean(copy.confirmed), fromCopy: true };
  for (const k of ["startedAt", "confirmedAt", "autoStartedAt"]) if (isTime(copy[k])) r[k] = copy[k];
  const entries = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.entries(o).slice(0, 100) : []);
  const done = entries(copy.done).filter(([k, d]) => /^[a-z0-9-]+:(regulator|individuals)$/.test(k) && isTime(d?.at));
  if (done.length) r.done = Object.fromEntries(done.map(([k, d]) => [k, { at: d.at }]));
  const drafts = entries(copy.drafts).filter(([k, d]) => /^[a-z0-9-]+:(regulator|individuals)$/.test(k)
    && isAtlassianUrl(d?.url));
  if (drafts.length) r.drafts = Object.fromEntries(drafts.map(([k, d]) => [k, { title: short(d.title, 300).replace(/\s+/g, " "), url: d.url,
    at: isTime(d.at) ? d.at : null, fingerprint: short(d.fingerprint, 40) }]));
  const regimes = entries(copy.regimes).filter(([k, f]) => /^[a-z0-9-]{1,40}$/.test(k) && f && typeof f === "object");
  if (regimes.length) r.regimes = Object.fromEntries(regimes.map(([k, f]) => [k, {
    reportable: typeof f.reportable === "boolean" ? f.reportable : null,
    determinedAt: isTime(f.determinedAt) ? f.determinedAt : null }]));
  if (Number.isInteger(copy.affected) && copy.affected >= 0 && copy.affected <= 1e10) r.affected = copy.affected;
  // The systems as recorded at confirmation: only well-formed entries with a known cloud region.
  if (Array.isArray(copy.systemsSnapshot) && copy.systemsSnapshot.length <= 200) {
    const snap = copy.systemsSnapshot.filter((x) => x && typeof x === "object" && typeof x.id === "string" && x.id.length <= 100
      && typeof x.name === "string" && x.name.length <= 200 && typeof x.region === "string" && isKnownRegion(x.region))
      .map((x) => ({ id: x.id, name: x.name.replace(/\s+/g, " "), region: x.region,
        categories: (Array.isArray(x.categories) ? x.categories : []).filter((c) => typeof c === "string").slice(0, 50).map((c) => c.slice(0, 100)) }));
    if (snap.length === copy.systemsSnapshot.length) r.systemsSnapshot = snap;
  }
  const answers = entries(copy.answers).filter(([k, a]) => /^[a-z0-9_]+$/.test(k) && typeof a?.value === "string");
  if (answers.length) r.answers = Object.fromEntries(answers.map(([k, a]) => [k, { value: a.value.slice(0, ANSWER_MAX),
    at: isTime(a.at) ? a.at : null, sourceKey: short(a.sourceKey, 40) }]));
  return r;
}

/** The soonest open fixed deadline of a record, for the JQL index; null if none or on error. */
export async function nextDeadline(record) {
  try {
    const view = assessIncident(await getSettingsAnywhere(), record);
    const n = view.clocks.find((c) => c.deadlineUtc && c.state !== "notified");
    return n ? { due: n.deadlineUtc, what: `${n.law} ${n.stageLabel || n.audience}`.slice(0, 120) } : null;
  } catch (e) {
    console.warn(`Breach Clock: next deadline not indexed: ${e.message}`);
    return null;
  }
}

/** The live incident record, or null (also null after a reset: see resetRecord). */
export async function getIncident(issueId) {
  const record = (await kvs.get(`incident:${issueId}`)) || null;
  return record && !record.reset ? record : null;
}

/**
 * Reset a clock without losing its trail: the facts go, the history stays under the same key
 * as { reset: true, resetAt, audit }, with `entry` appended. A clock started later on the same
 * issue continues this history (putIncident), so a reset can never hide what came before it.
 * Returns the kept history.
 */
export async function resetRecord(issueId, entry) {
  const key = `incident:${issueId}`;
  const record = (await kvs.get(key)) || {};
  const audit = [...(record.audit || []), chained(record.audit || [], entry)].slice(-200);
  await kvs.set(key, { reset: true, resetAt: entry.at, audit });
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`,
      { method: "DELETE" });
    if (!res.ok && res.status !== 404) console.warn(`Breach Clock: removing the copy on ${issueId} failed (${res.status})`);
  } catch (e) {
    console.warn(`Breach Clock: removing the copy on ${issueId} failed: ${e.message}`);
  }
  return audit;
}

/** Save an incident record and copy it to the issue property. */
export async function putIncident(issueId, record) {
  const current = await kvs.get(`incident:${issueId}`);
  if (current?.reset && current.audit?.length) {
    // First save after a reset: the new clock's history continues the one kept by the reset.
    record = { ...record, audit: continueChain(current.audit, record.audit || []) };
  }
  await kvs.set(`incident:${issueId}`, record);
  await putJson(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`, incidentCopy(record, await nextDeadline(record)),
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
  const raw = (await kvs.get(`incident:${issueId}`)) || null;
  if (raw) return raw.reset ? null : raw; // after a reset there is no clock; never the old copy
  // The copy is only for an installation that holds nothing of its own (the Confluence one the
  // MCP gateway uses). Where the settings are stored, the records are too: no record, no clock.
  if (await getStoredSettings()) return null;
  try {
    return fromCopy(await getJson(route`/rest/api/3/issue/${issueId}/properties/${INCIDENT_PROPERTY}`));
  } catch (e) {
    console.warn(`Breach Clock: reading the incident copy on ${issueId} failed: ${e.message}`);
    return null;
  }
}

/**
 * Breach clocks from the issue property copies, as the user (so only issues they can see):
 * [{ issue: { id, key, summary, closed? }, incident }]. Used when this installation's KVS has
 * none. Open work items first; then the closed ones (issue.closed = true), newest change first,
 * so the caller can keep those that still have a notice not recorded as filed.
 */
export async function incidentsFromCopies(limit = 100) {
  const search = async (clause, closed) => {
    const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql: `issue.property[${INCIDENT_PROPERTY}].active = "yes" AND ${clause}`,
        fields: ["summary"], properties: [INCIDENT_PROPERTY], maxResults: limit }),
    });
    if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
    return ((await res.json()).issues || [])
      .map((i) => ({ issue: { id: i.id, key: i.key, summary: i.fields?.summary || "", ...(closed ? { closed: true } : {}) },
        incident: fromCopy(i.properties?.[INCIDENT_PROPERTY]) }))
      .filter((r) => r.incident);
  };
  const open = await search("statusCategory != Done", false);
  let closed = [];
  try {
    closed = await search("statusCategory = Done ORDER BY updated DESC", true);
  } catch (e) {
    console.warn(`Breach Clock: closed work items were not searched: ${e.message}`);
  }
  return [...open, ...closed];
}
