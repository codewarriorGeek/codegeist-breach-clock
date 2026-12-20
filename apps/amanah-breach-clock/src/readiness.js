/**
 * Filing readiness: what each open notice needs, what Breach Clock already knows, who was asked
 * for the rest, and how ready the team is to file. Pure functions over the incident record and
 * the engine's view (tested in test/readiness.test.js).
 *
 * Design choice: drafting is never blocked. GDPR Art. 33(4) and Saudi PDPL Implementing
 * Regulation Art. 24(2) expect a notice on time with the facts known so far, completed in
 * phases. So Breach Clock shows readiness, assigns the gaps and fills them in as answers come,
 * instead of holding the notice back until every fact is in.
 *
 * Incident fields used here (all optional):
 *   answers:   { [itemKey]: { value, by, at, sourceKey, sourceUrl } }   facts provided in tasks
 *   factTasks: { [itemKey]: { issueKey, issueId, assignee, at } }       open fact tasks
 *   audit:     [{ at, by, what }]                                         newest last
 *   drill:     true for practice drills
 */
import NOTICE_CONTENTS from "./notice-contents.json" with { type: "json" };
import { DELAY_KEYS, FACTS, factKey, noticeFacts, prefill } from "./notice.js";
import { chained } from "./history.js";

const AUDIT_MAX = 100;

/** Clocks a notice is still owed for (fixed deadline or not), not yet marked notified. */
function openClocks(view) {
  return view.clocks.filter((c) => c.state !== "notified" && NOTICE_CONTENTS[c.packId]?.[c.audience]);
}

/**
 * Every item the open notices require, deduplicated by item key, with its status:
 *   known    Breach Clock holds the answer (incident facts or settings)
 *   answered someone answered it in a fact task
 *   partial  part of it is known (for example data categories from the Data Map)
 *   asked    a fact task is open
 *   missing  nobody has it yet
 */
export function requiredFacts({ view, incident, settings }) {
  const byKey = new Map();
  for (const clock of openClocks(view)) {
    const contents = NOTICE_CONTENTS[clock.packId][clock.audience];
    const overdue = clock.state === "overdue";
    const facts = noticeFacts({ view, clock, settings, incident });
    for (const item of contents.items) {
      if (DELAY_KEYS.has(item.key) && !overdue) continue;
      const key = factKey(item.key);
      if (key === "awareness") continue; // a core fact, shown with who confirmed it
      const entry = byKey.get(key) || { key, label: FACTS[key]?.label || item.label, needs: [], status: "missing" };
      entry.needs.push({ law: clock.law, audience: clock.audience, stageLabel: clock.stageLabel || null, recipient: clock.recipient || null, article: contents.article || clock.article,
        item: item.label, lawText: item.law_text, source: contents.source || clock.source });
      const answer = (incident.answers || {})[key];
      const task = (incident.factTasks || {})[key];
      const known = prefill(item, facts);
      let status;
      if (answer?.value) status = "answered";
      else if (known?.full) status = "known";
      else if (task) status = "asked";
      else if (known) status = "partial";
      else status = "missing";
      // The strongest status wins when several laws need the same item.
      const rank = { answered: 4, known: 3, asked: 2, partial: 1, missing: 0 };
      if (rank[status] >= rank[entry.status] || entry.needs.length === 1) {
        entry.status = status;
        entry.value = answer?.value || (known ? known.value : null);
        entry.answer = answer || null;
        entry.task = task || null;
      }
      byKey.set(key, entry);
    }
  }
  return [...byKey.values()];
}

/** The three facts every clock depends on, with who confirmed them and how. */
export function coreFacts(incident) {
  const confirmed = Boolean(incident.confirmed || !incident.auto);
  const how = incident.confirmedVia === "agent" ? "in the agent" : "in the Breach Clock panel";
  const who = incident.confirmedBy || incident.startedBy || null;
  const when = incident.confirmedAt || (incident.auto ? null : incident.startedAt) || null;
  const base = { confirmed, by: confirmed ? who : null, at: confirmed ? when : null, how: confirmed ? how : null };
  return [
    { key: "personal_data", label: "Personal data involved", value: incident.personalData ? "Yes" : "No", ...base },
    { key: "awareness_time", label: "Time the organisation became aware",
      value: `${incident.awareAt.replace("T", " ").slice(0, 16)} UTC`, ...base },
    { key: "affected_systems", label: "Affected systems", value: (incident.systemIds || []).length
      ? `${incident.systemIds.length} system(s) from the Data Map` : "None ticked", ...base },
  ];
}

/**
 * Readiness to file: { percent, done, total, ready, core, items, missing, next }.
 * Core facts count once each; each required item counts once. "known" and "answered" are done.
 */
export function readiness({ view, incident, settings }) {
  const core = coreFacts(incident);
  const items = incident.personalData ? requiredFacts({ view, incident, settings }) : [];
  const doneItems = items.filter((i) => i.status === "known" || i.status === "answered").length;
  const doneCore = core.filter((c) => c.confirmed).length;
  const total = core.length + items.length;
  const done = doneCore + doneItems;
  const missing = items.filter((i) => i.status === "missing" || i.status === "partial");
  let next = null;
  if (doneCore < core.length) next = "Confirm the affected systems and the time you became aware.";
  else if (missing.length) next = `Ask for the ${missing.length} missing fact${missing.length > 1 ? "s" : ""} (create fact tasks).`;
  else if (items.some((i) => i.status === "asked")) next = "Wait for the open fact tasks, then draft again.";
  else if (items.length) next = "All required facts are in: draft (or draft again) and file.";
  return { percent: total ? Math.round((100 * done) / total) : 100, done, total,
    ready: done === total, core, items, missing, next };
}

function duration(ms) {
  const m = Math.round(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${min}m`;
  return `${min}m`;
}

/** "2d 14h early" / "5h 10m late" for a notice filed at `filedAt` against its deadline. */
export function filingMargin(clock, filedAt) {
  if (!clock.deadlineUtc || !filedAt) return null;
  const ms = new Date(clock.deadlineUtc) - new Date(filedAt);
  return { early: ms >= 0, label: `${duration(ms)} ${ms >= 0 ? "early" : "late"}` };
}

/** A short fingerprint of the facts a draft was built from; a draft is stale when it changes. */
export function factsFingerprint(incident, settings) {
  const parts = [incident.personalData, incident.awareAt, [...(incident.systemIds || [])].sort(),
    Object.entries(incident.answers || {}).map(([k, a]) => [k, a.value]).sort(), settings.dpoContact || ""];
  // Reporting-duty facts (added 15 Dec) only when present, so older drafts keep their fingerprint.
  if (incident.regimes || typeof incident.affected === "number") {
    parts.push(Object.entries(incident.regimes || {}).sort(), incident.affected ?? null);
  }
  const text = JSON.stringify(parts);
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Draft keys whose facts changed after they were drafted. */
export function staleDrafts(incident, settings) {
  const now = factsFingerprint(incident, settings);
  return Object.entries(incident.drafts || {})
    .filter(([, d]) => d.fingerprint && d.fingerprint !== now).map(([k]) => k);
}

/** Append an audit entry (immutably), keeping the newest AUDIT_MAX. */
export function withAudit(incident, by, what, at = new Date()) {
  const prior = incident.audit || [];
  const audit = [...prior, chained(prior, { at: at.toISOString(), by: by || null, what })];
  const dropped = Math.max(0, audit.length - AUDIT_MAX);
  // Older entries beyond the limit are not kept; the count is, so the panel never shows a
  // shortened history as a complete one.
  return dropped ? { ...incident, audit: audit.slice(-AUDIT_MAX), auditDropped: (incident.auditDropped || 0) + dropped }
    : { ...incident, audit };
}

/**
 * Practice drill score out of 100, from the drill's own timestamps:
 *   facts confirmed (25): full within 30 minutes of the start, half within 4 hours;
 *   first notice drafted (25): full within 2 hours, half within 24 hours;
 *   required facts gathered (30): share of readiness done;
 *   filed before the deadline (20): every fixed-deadline regulator notice marked notified early.
 */
export function drillScore({ view, incident, settings, now = new Date() }) {
  const start = new Date(incident.startedAt || incident.awareAt);
  const mins = (iso) => (iso ? (new Date(iso) - start) / 60_000 : null);
  const parts = [];
  const confirmedMin = incident.confirmed ? mins(incident.confirmedAt) : null;
  const factsPts = confirmedMin === null ? 0 : confirmedMin <= 30 ? 25 : confirmedMin <= 240 ? 13 : 5;
  parts.push({ label: "Facts confirmed", points: factsPts, max: 25,
    detail: confirmedMin === null ? "not yet" : `after ${duration(confirmedMin * 60_000)}` });
  const firstDraft = Object.values(incident.drafts || {}).map((d) => d.at).sort()[0];
  const draftMin = mins(firstDraft);
  const draftPts = draftMin === null ? 0 : draftMin <= 120 ? 25 : draftMin <= 1440 ? 13 : 5;
  parts.push({ label: "First notice drafted", points: draftPts, max: 25,
    detail: draftMin === null ? "not yet" : `after ${duration(draftMin * 60_000)}` });
  const r = readiness({ view, incident, settings });
  parts.push({ label: "Required facts gathered", points: Math.round((30 * r.done) / Math.max(r.total, 1)), max: 30,
    detail: `${r.done} of ${r.total}` });
  const regulator = view.clocks.filter((c) => c.audience === "regulator" && c.deadlineUtc);
  const filedEarly = regulator.filter((c) => c.notified && filingMargin(c, c.notified.at)?.early).length;
  const filePts = regulator.length ? Math.round((20 * filedEarly) / regulator.length) : 20;
  parts.push({ label: "Filed before the deadline", points: filePts, max: 20,
    detail: regulator.length ? `${filedEarly} of ${regulator.length} regulator notices` : "no fixed deadline" });
  return { score: parts.reduce((a, p) => a + p.points, 0), parts, elapsed: duration(now - start) };
}
