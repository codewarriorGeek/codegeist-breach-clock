/**
 * Changes that must never happen silently, and deadlines that must not go quiet.
 *
 *   Settings changes: every save is logged (who, when, which settings, never their values). When
 *   a save changes the laws an incident is under, the incident gets a chained history entry and
 *   one internal comment. Up to SCOPE_NOW incidents are handled inside the save; the hourly job
 *   catches the rest by comparing the laws each incident last saw (lawsSeen) with the laws now.
 *
 *   Closed work items: reminders are keyed on fixed deadlines not recorded as filed, not on the
 *   work item's status. A work item closed with such a deadline gets one comment and one history
 *   entry saying so, and its reminders continue.
 *
 * All Forge and Jira calls go through `io`, so this file is tested with fakes
 * (test/settings-change.test.js, test/closed-incidents.test.js).
 */
import { assessIncident, lawsInScope, noticeTo, remindersDue, unfiledFixed } from "./core.js";
import { withAudit } from "./readiness.js";

export const SCOPE_NOW = 25;    // incidents recorded inside one settings save
export const SCOPE_LATER = 200; // further changed incidents marked for the hourly job
const EXTRA_STATUS_CHECKS = 100; // status reads per hourly run beyond the incidents with a reminder due
const SCOPE_FIELDS = new Set(["markets", "controllerCountry", "systems", "regimes"]);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const names = (list) => (list.length ? list.join(", ") : "none");
const utc = (iso) => `${String(iso).slice(0, 16).replace("T", " ")} UTC`;

/**
 * Which settings differ between two normalised settings: names only, never values. The Data Map
 * and its owners are told apart, so naming an owner does not read as a change to the systems.
 */
export function changedFields(before, after) {
  const b = before || {};
  const a = after || {};
  const fields = [];
  for (const k of ["markets", "controllerCountry", "regimes", "timeZone", "incidentLabel", "dpoContact",
    "noticeSpaceKey", "factOwner", "requireApproval"]) {
    const norm = (v) => (Array.isArray(v) ? [...v].sort() : v ?? null);
    if (!same(norm(b[k]), norm(a[k]))) fields.push(k);
  }
  const plain = (s) => (s.systems || []).map(({ id, name, region, categories }) => ({ id, name, region, categories: categories || [] }));
  const owners = (s) => (s.systems || []).filter((x) => x.owner).map(({ id, owner }) => [id, owner]);
  if (!same(plain(b), plain(a))) fields.push("systems");
  if (!same(owners(b), owners(a))) fields.push("systemOwners");
  return fields;
}

/** True when a settings save with these changed fields can change the laws of an incident. */
export function touchesScope(fields) {
  return (fields || []).some((f) => SCOPE_FIELDS.has(f));
}

/** One log entry for a settings save. `via` is "settings", "demo", "judge-mode" or "drill". */
export function logEntry({ at, by, via, fields }) {
  return { at, by: by || null, via, fields: [...fields] };
}

const hasOpenClock = (view) => view.clocks.some((c) => c.state !== "notified");

/**
 * History entry and comment text for one incident whose laws changed. `settings` is false when
 * the hourly job finds a change that no logged settings save explains (for example an app
 * update that changed a law pack): the entry then does not blame a settings save.
 */
function scopeTexts(before, after, savedAt, settings = true) {
  const what = settings ? `Settings change: laws in scope were ${names(before)}; now ${names(after)}`
    : `Laws in scope changed with no settings save logged for it (the law packs may have been updated): were ${names(before)}; now ${names(after)}`;
  const comment = `${settings
    ? `Breach Clock: the settings were changed${savedAt ? ` (${utc(savedAt)})` : ""} and the laws in scope for this incident changed with them. `
    : "Breach Clock: the laws in scope for this incident changed, and no settings save is logged for it (the law packs may have been updated). "}`
    + `Before: ${names(before)}. Now: ${names(after)}. `
    + "The deadlines on this work item were recalculated: check the Breach Clock panel. The change is recorded in the incident's history.";
  return { what, comment };
}

/**
 * Write one scope change: the history entry always, the comment only when asked. Reads the
 * record fresh, so nothing saved meanwhile is lost. Returns true when written.
 */
async function writeScopeChange(io, issueId, { before, after, by, savedAt, comment, now, settings = true }) {
  const fresh = await io.getIncident(issueId);
  if (!fresh) return false;
  const t = scopeTexts(before, after, savedAt, settings);
  await io.putIncident(issueId, withAudit({ ...fresh, lawsSeen: after, lawsSeenAt: now.toISOString() }, by || null, t.what, now));
  if (comment) await io.postComment(issueId, t.comment);
  return true;
}

/**
 * After a settings save: find this installation's incidents whose laws in scope differ between
 * the settings before and after. The newest SCOPE_NOW get their history entry (and a comment
 * when a notice is still open) at once, in parallel. Further ones, up to SCOPE_LATER, are marked
 * with the laws they had, so the hourly job records the change. One failing incident does not
 * stop the others, and never fails the save.
 * io: listIncidents(), getIncident(id), putIncident(id, record), postComment(id, text),
 *     getRaw(id), setRaw(id, record)
 * Returns { changed, recorded, later }.
 */
export async function recordScopeChanges(io, { before, after, by, now = new Date() }) {
  const changed = [];
  for (const { issueId, incident } of await io.listIncidents()) {
    if (!incident || incident.reset) continue;
    try {
      const bv = assessIncident(before, incident, now);
      const av = assessIncident(after, incident, now);
      const b = lawsInScope(bv);
      const a = lawsInScope(av);
      if (!same(b, a)) changed.push({ issueId, incident, before: b, after: a, open: hasOpenClock(bv) || hasOpenClock(av) });
    } catch (e) {
      console.warn(`Breach Clock: settings change not checked for issue ${issueId}: ${e.message}`);
    }
  }
  changed.sort((x, y) => String(y.incident.awareAt || "").localeCompare(String(x.incident.awareAt || "")));
  const savedAt = now.toISOString();
  const first = changed.slice(0, SCOPE_NOW);
  const done = await Promise.allSettled(first.map((c) => writeScopeChange(io, c.issueId,
    { before: c.before, after: c.after, by, savedAt, comment: c.open, now })));
  const recorded = done.filter((r) => r.status === "fulfilled" && r.value).length;
  for (const r of done) if (r.status === "rejected") console.error(`Breach Clock: settings change not recorded on an incident: ${r.reason?.message}`);
  // The rest: remember the laws they had, so the hourly job sees the difference and records it.
  const rest = changed.slice(SCOPE_NOW, SCOPE_NOW + SCOPE_LATER);
  for (let i = 0; i < rest.length; i += 25) {
    await Promise.allSettled(rest.slice(i, i + 25).map(async (c) => {
      const fresh = await io.getRaw(c.issueId);
      if (fresh && !fresh.reset) await io.setRaw(c.issueId, { ...fresh, lawsSeen: c.before });
    }));
  }
  return { changed: changed.length, recorded, later: changed.length - recorded };
}

/** "EU GDPR notice to the regulator, due 21 December 2026, 09:49 (OVERDUE)" for each open fixed deadline. */
function unfiledList(open) {
  return open.map((c) => `${c.law} ${noticeTo(c)}, due ${c.deadlineLocal || `${c.deadlineUtc} UTC`}${c.state === "overdue" ? " (OVERDUE)" : ""}`).join("; ");
}

/**
 * A work item seen closed (status category "done") while a fixed deadline is not recorded as
 * filed: one internal comment and one history entry, once (the closedNotice flag). When the work
 * item is seen open again the flag is dropped, so closing it again later is noticed again.
 * Returns "noticed", "cleared" or null.
 */
export async function closedCheck(io, issueId, incident, { settings, category, now = new Date() }) {
  if (!incident || incident.reset) return null;
  if (category !== "done") {
    if (incident.closedNotice && category) {
      const fresh = await io.getRaw(issueId);
      if (fresh?.closedNotice) {
        const { closedNotice, ...rest } = fresh;
        await io.setRaw(issueId, rest);
      }
      return "cleared";
    }
    return null;
  }
  if (incident.closedNotice) return null;
  const open = unfiledFixed(assessIncident(settings, incident, now));
  if (open.length === 0) return null;
  const n = open.length;
  const posted = await io.postComment(issueId,
    `Breach Clock: this work item was closed with ${n} notice${n === 1 ? "" : "s"} not recorded as filed: ${unfiledList(open)}. `
    + "The clocks keep running and the reminders continue until each notice is marked filed in the Breach Clock panel, or a person records there that it is not required.");
  if (!posted) return null; // tried again the next time the work item is seen closed
  const fresh = (await io.getIncident(issueId)) || incident;
  await io.putIncident(issueId, withAudit({ ...fresh, closedNotice: { at: now.toISOString(), count: n } }, null,
    `Work item closed with ${n} notice${n === 1 ? "" : "s"} not recorded as filed: ${open.map((c) => `${c.law} ${noticeTo(c)}`).join("; ")}`, now));
  return "noticed";
}

/**
 * The hourly pass over every stored incident:
 *   1. a settings change that changed its laws since they were last seen gets its history entry
 *      (and a comment while a notice is open); a record with no lawsSeen yet is only stamped;
 *   2. the reminders now due are posted, also on a closed work item: what counts is a fixed
 *      deadline not recorded as filed;
 *   3. a closed work item with such a deadline gets the "closed with N notices" comment once.
 * A work item the app cannot read (deleted, or access lost) is counted and skipped; its record
 * is kept. A reminder is recorded as sent only when its comment was posted, on a fresh read.
 * io: settings, listIncidents(), statusCategory(id) -> "new" | "indeterminate" | "done" | null,
 *     postComment(id, text) -> boolean, getIncident(id), putIncident(id, record), getRaw(id),
 *     setRaw(id, record), lastSettingsChange: { at, by } | null, now
 * Returns { checked, posted, unreadable, closedNotices, scopeChanges }.
 */
export async function runReminders(io) {
  const now = io.now || new Date();
  const { settings } = io;
  const out = { checked: 0, posted: 0, unreadable: 0, closedNotices: 0, scopeChanges: 0 };
  let extra = 0;
  for (const { issueId, incident: listed } of await io.listIncidents()) {
    if (!listed || listed.reset) continue; // history kept after a reset; no clock runs
    try {
      out.checked += 1;
      let incident = listed;
      const view = assessIncident(settings, incident, now);
      const scope = lawsInScope(view);
      if (!Array.isArray(incident.lawsSeen)) {
        // First time this record is seen by the check: remember its laws, write no entry.
        const fresh = await io.getRaw(issueId);
        if (fresh && !fresh.reset && !Array.isArray(fresh.lawsSeen)) {
          await io.setRaw(issueId, { ...fresh, lawsSeen: scope, lawsSeenAt: now.toISOString() });
        }
      } else if (!same(incident.lawsSeen, scope)) {
        // Explained by a settings save only if one that touches the laws was logged since the
        // laws were last seen; otherwise the entry does not name a save or a person.
        const last = io.lastSettingsChange || null;
        const bySettings = Boolean(last?.at) && Date.parse(last.at) >= (Date.parse(incident.lawsSeenAt || "") || 0);
        // A comment while a notice is open, or when a law left before anything was filed.
        const open = hasOpenClock(view) || (Boolean(incident.personalData) && Object.keys(incident.done || {}).length === 0);
        if (await writeScopeChange(io, issueId, { before: incident.lawsSeen, after: scope, by: bySettings ? last.by : null,
          savedAt: bySettings ? last.at : null, comment: open, now, settings: bySettings })) out.scopeChanges += 1;
        incident = (await io.getIncident(issueId)) || incident;
      }
      const due = remindersDue(view, incident);
      if (due.posts.length === 0) {
        // Nothing to post this hour. A work item closed after its last reminder is normally
        // noticed by the issue event; as a safety net, look at the status of incidents with an
        // overdue notice that have no "closed" note yet (a bounded number per run).
        if (!incident.closedNotice && extra < EXTRA_STATUS_CHECKS && unfiledFixed(view).some((c) => c.state === "overdue")) {
          extra += 1;
          const status = await io.statusCategory(issueId);
          if (status === null) out.unreadable += 1;
          else if (status === "done" && (await closedCheck(io, issueId, incident, { settings, category: status, now })) === "noticed") out.closedNotices += 1;
        }
        continue;
      }
      const category = await io.statusCategory(issueId);
      if (category === null) { out.unreadable += 1; continue; }
      if (category === "done" && (await closedCheck(io, issueId, incident, { settings, category, now })) === "noticed") {
        out.closedNotices += 1;
      }
      const sent = [];
      for (const p of due.posts) {
        const text = category === "done"
          ? `${p.text}\nThis work item is closed, but the notice is not recorded as filed.` : p.text;
        if (await io.postComment(issueId, text)) { out.posted += 1; sent.push(...p.keys); }
      }
      if (sent.length) {
        const fresh = await io.getRaw(issueId);
        if (fresh) await io.setRaw(issueId, { ...fresh, reminded: [...new Set([...(fresh.reminded || []), ...sent])] });
      }
    } catch (e) {
      console.error(`Breach Clock reminder check failed for issue ${issueId}: ${e.message}`);
    }
  }
  if (out.unreadable) {
    console.warn(`Breach Clock reminders: ${out.unreadable} work item(s) could not be read (deleted, or the app lost access); their records are kept and no reminder was posted`);
  }
  return out;
}
