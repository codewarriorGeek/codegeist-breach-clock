/**
 * Closed Atlassian accounts: the app stores account IDs (who started, confirmed, filed, drafted or
 * answered, in each incident record and its audit history, and the privacy lead in the settings).
 * Atlassian asks apps that store personal data to report those accounts regularly and to erase
 * the data of accounts that have been closed. Once per reporting cycle (7 days, Atlassian's default;
 * checked from the hourly job, so not at a fixed time of day) the app:
 *
 *   1. collects every account ID it stores, with the last time it stored each one;
 *   2. reports them through Forge's personal data reporting API (privacy.reportPersonalData);
 *   3. replaces every ID Atlassian reports as closed with null, in KVS and in the Jira copies,
 *      and notes the removal in the incident's history (without the ID).
 *
 * "updated" answers need no action: the app keeps only IDs, never names or other profile data.
 */
import { withAudit } from "./readiness.js";

/** Fields that hold an account ID, and the sibling field holding when it was stored. */
const ID_FIELDS = { by: "at", startedBy: "startedAt", confirmedBy: "confirmedAt", assignee: "at", factOwner: null, owner: null };
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
export const CHECK_EVERY_MS = 7 * 24 * 60 * 60 * 1000; // Atlassian's default cycle period
export const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;     // after a failed report

function laterIso(a, b) {
  if (!a) return b;
  if (!b) return a;
  return new Date(a) > new Date(b) ? a : b;
}

/**
 * Every account ID in a stored value (an incident record or the settings), walked at any depth.
 * Adds to `found`, a Map of accountId -> latest ISO time it was stored (or `fallbackIso`).
 */
export function accountsIn(value, fallbackIso, found = new Map()) {
  if (Array.isArray(value)) {
    for (const v of value) accountsIn(v, fallbackIso, found);
  } else if (value && typeof value === "object") {
    for (const [key, v] of Object.entries(value)) {
      if (key in ID_FIELDS && typeof v === "string" && ACCOUNT_ID.test(v)) {
        const timeKey = ID_FIELDS[key];
        const t = timeKey && typeof value[timeKey] === "string" && !Number.isNaN(Date.parse(value[timeKey]))
          ? new Date(value[timeKey]).toISOString() : fallbackIso;
        found.set(v, laterIso(found.get(v), t));
      } else if (v && typeof v === "object") {
        accountsIn(v, fallbackIso, found);
      }
    }
  }
  return found;
}

/**
 * A copy of `value` with every ID in `closed` (a Set) replaced by null, and how many were removed.
 * Nothing else changes.
 */
export function scrubAccounts(value, closed) {
  let removed = 0;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    const out = {};
    for (const [key, x] of Object.entries(v)) {
      if (key in ID_FIELDS && typeof x === "string" && closed.has(x)) {
        out[key] = null;
        removed += 1;
      } else {
        out[key] = walk(x);
      }
    }
    return out;
  };
  return { value: walk(value), removed };
}

/**
 * Run the check. `io` keeps this testable:
 *   listIncidents() -> [{ issueId, incident }]       every stored incident record
 *   saveIncident(issueId, incident)                  KVS and the Jira copy
 *   getIncident(issueId) -> incident | null          optional: a fresh read just before erasing
 *   saveRaw(issueId, record)                         optional: write a reset record as it is
 *   getSettings() -> settings | null                 this installation's stored settings
 *   saveSettings(settings)
 *   getSettingsLog() -> [{ at, by, via, fields }]    optional: the settings change log
 *   saveSettingsLog(log)
 *   report([{ accountId, updatedAt }]) -> [{ accountId, status }]
 *   now: Date
 * Returns { reported, closed, incidentsChanged, settingsChanged }, plus logChanged: true when
 * a closed account was erased from the settings change log.
 */
export async function reportAndEraseClosedAccounts(io) {
  const now = io.now || new Date();
  const fallback = now.toISOString();
  const incidents = await io.listIncidents();
  const settings = await io.getSettings();
  const found = new Map();
  const log = io.getSettingsLog ? (await io.getSettingsLog()) || [] : [];
  for (const { incident } of incidents) accountsIn(incident, fallback, found);
  if (settings) accountsIn(settings, fallback, found);
  accountsIn(log, fallback, found);

  const accounts = [...found].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
  const result = { reported: accounts.length, closed: 0, incidentsChanged: 0, settingsChanged: false };
  if (!accounts.length) return result;

  const updates = (await io.report(accounts)) || [];
  const closed = new Set(updates.filter((u) => u?.status === "closed" && found.has(u.accountId)).map((u) => u.accountId));
  result.closed = closed.size;
  if (!closed.size) return result;

  for (const { issueId, incident: listed } of incidents) {
    if (!scrubAccounts(listed, closed).removed) continue;
    // Re-read: the record may have changed while Atlassian answered; never save the old snapshot.
    const incident = io.getIncident ? await io.getIncident(issueId) : listed;
    if (!incident) {
      // A record kept only for its history after a reset (no live clock): erase in place.
      if (listed?.reset && io.saveRaw) {
        const kept = scrubAccounts(listed, closed);
        await io.saveRaw(issueId, kept.value);
        result.incidentsChanged += 1;
      }
      continue;
    }
    const { value, removed } = scrubAccounts(incident, closed);
    if (!removed) continue;
    const plural = removed === 1 ? "" : "s";
    await io.saveIncident(issueId, withAudit(value, null,
      `Removed ${removed} reference${plural} to a closed Atlassian account (personal data erasure)`, now));
    result.incidentsChanged += 1;
  }
  if (settings) {
    const { value, removed } = scrubAccounts(settings, closed);
    if (removed) {
      await io.saveSettings(value);
      result.settingsChanged = true;
    }
  }
  // The settings change log names who saved: a closed account is erased there too.
  if (log.length && io.saveSettingsLog) {
    const { value, removed } = scrubAccounts(log, closed);
    if (removed) {
      await io.saveSettingsLog(value);
      result.logChanged = true;
    }
  }
  return result;
}
