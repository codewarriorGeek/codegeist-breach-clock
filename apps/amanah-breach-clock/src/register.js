/**
 * Breach register: one Confluence page that lists every incident Breach Clock holds, notified or
 * not, with its facts, the duties that applied, what was filed and when, and the state of its
 * tamper-evident history.
 *
 * Why: the notice is only half of the duty. GDPR Art. 33(5) says the controller "shall document
 * any personal data breaches, comprising the facts relating to the personal data breach, its
 * effects and the remedial action taken", so that the authority can verify compliance; UK GDPR
 * has the same article. That includes breaches that were never notified, with the reason. The
 * register is built from records the app already keeps, so it costs the team one click.
 *
 * Pure functions (tested in test/register.test.js). The page is created as an unpublished draft,
 * like every notice: a person reviews it before anyone else sees it.
 */
import { escapeXml } from "./notice.js";
import { verifyHistory } from "./history.js";
import { filingMargin } from "./readiness.js";

const utc = (iso) => (iso ? `${String(iso).replace("T", " ").slice(0, 16)} UTC` : null);

function recipientOf(clock, view) {
  if (clock.recipient) return clock.recipient;
  if (clock.audience !== "regulator") return "affected individuals";
  return (view.laws.find((l) => l.id === clock.packId) || {}).regulator || "the regulator";
}

/** One line per duty: what was owed, to whom, by when, and what happened. */
export function dutyLines(view) {
  const lines = view.clocks.map((c) => {
    const what = `${c.law}${c.stageLabel ? `, ${c.stageLabel}` : ""} (${c.article}) to ${recipientOf(c, view)}`;
    if (c.notified) {
      const margin = filingMargin(c, c.notified.at);
      return { what, state: "filed", text: `filed ${utc(c.notified.at)}${margin ? `, ${margin.label}` : ""}` };
    }
    if (!c.deadlineUtc) return { what, state: "open", text: `no fixed deadline (${c.rule || "without undue delay"}); not filed` };
    return { what, state: c.state === "overdue" ? "overdue" : "open",
      text: `${c.state === "overdue" ? "OVERDUE, was due" : "due"} ${utc(c.deadlineUtc)}; not filed` };
  });
  for (const r of view.regimes || []) {
    if (r.reportable === false) {
      lines.push({ what: `${r.name}`, state: "not-reportable",
        text: `recorded by a person as not reportable${r.determinedAt ? ` on ${utc(r.determinedAt)}` : ""}` });
    }
  }
  return lines;
}

/**
 * One register row from an incident: { key, summary, awareAt, personalData, systems, facts,
 * duties, outcome, history }.
 * @param item { issue: { key, summary }, incident, view }
 */
export function registerRow({ issue, incident, view }) {
  const answers = incident.answers || {};
  const fact = (k) => (answers[k]?.value ? String(answers[k].value).slice(0, 600) : null);
  const duties = dutyLines(view);
  const owed = duties.filter((d) => d.state !== "not-reportable");
  let outcome;
  if (owed.length === 0) {
    outcome = incident.personalData
      ? "No notification duty found for the affected systems and markets."
      : "Not notified: no personal data involved and no reporting duty applies.";
  } else if (owed.every((d) => d.state === "filed")) outcome = "All notices filed.";
  else if (owed.some((d) => d.state === "overdue")) outcome = "A notice is overdue.";
  else outcome = "Notices still open.";
  // A closed work item is not a finished incident: say so when a notice is not recorded as filed.
  const unfiled = owed.filter((d) => d.state !== "filed").length;
  if (issue.closed && unfiled) outcome = `${outcome} The work item is closed, but ${unfiled} notice${unfiled === 1 ? " is" : "s are"} not recorded as filed.`;
  const h = verifyHistory(incident.audit || []);
  return {
    key: issue.key,
    summary: issue.summary || "",
    awareAt: incident.awareAt || null,
    confirmed: Boolean(incident.confirmed || !incident.auto),
    personalData: Boolean(incident.personalData),
    systems: view.systems.map((s) => `${s.name} (${s.region})`),
    facts: { happened: fact("what_happened"), effects: fact("consequences"), measures: fact("measures") },
    duties,
    outcome,
    history: { entries: h.entries, ok: h.ok, complete: h.complete, head: h.head },
  };
}

/** Rows for the register, newest incident first; practice drills are left out and counted. */
export function registerRows(items) {
  const real = items.filter((i) => !i.incident.drill);
  const rows = real.map(registerRow)
    .sort((a, b) => String(b.awareAt || "").localeCompare(String(a.awareAt || "")));
  return { rows, drills: items.length - real.length };
}

const NOT_RECORDED = "<em>not recorded yet</em>";

/** The Confluence page (storage format): { title, body, count }. */
export function buildRegister({ rows, drills = 0, hidden = 0, older = 0, siteName = "", now = new Date(), disclaimer = "" }) {
  const stamp = now.toISOString().slice(0, 16).replace("T", " ");
  const title = `Breach register as at ${stamp} UTC (draft)`;
  const cell = (v) => (v ? escapeXml(v) : NOT_RECORDED);
  const left = [
    drills ? `${drills} practice drill(s) left out` : null,
    hidden ? `${hidden} incident(s) you cannot see in Jira left out` : null,
    older ? `${older} older incident(s) not included: this page holds the newest ${rows.length + drills + hidden}` : null,
  ].filter(Boolean).join("; ");
  const parts = [];
  parts.push(`<ac:structured-macro ac:name="note"><ac:rich-text-body><p><strong>Draft for review.</strong> Built by Amanah Breach Clock on ${
    escapeXml(stamp)} UTC${siteName ? ` from ${escapeXml(siteName)}` : ""}: ${rows.length} incident(s)${left ? ` (${escapeXml(left)})` : ""}. It lists every incident, including those that needed no notice, as GDPR Art. 33(5) asks. A person must check it before it is shared. ${
    escapeXml(disclaimer)}</p></ac:rich-text-body></ac:structured-macro>`);
  if (rows.length === 0) {
    parts.push("<p>No incidents are recorded yet.</p>");
    return { title, body: parts.join("\n"), count: 0 };
  }
  parts.push("<table><tbody><tr><th>Incident</th><th>Became aware</th><th>Facts, effects and measures</th><th>Duties and what was filed</th><th>Outcome</th><th>History check</th></tr>");
  for (const r of rows) {
    const duties = r.duties.length
      ? `<ul>${r.duties.map((d) => `<li>${escapeXml(d.what)}: ${d.state === "overdue" ? "<strong>" : ""}${escapeXml(d.text)}${d.state === "overdue" ? "</strong>" : ""}</li>`).join("")}</ul>`
      : "No duty applied.";
    parts.push(`<tr><td><strong>${escapeXml(r.key)}</strong><br/>${escapeXml(r.summary)}</td>`
      + `<td>${r.awareAt ? escapeXml(utc(r.awareAt)) : NOT_RECORDED}${r.confirmed ? "" : "<br/><em>counted from when the work item was created; not confirmed by a person</em>"}</td>`
      + `<td><p><strong>Personal data:</strong> ${r.personalData ? "yes" : "no"}</p>`
      + `<p><strong>Systems:</strong> ${r.systems.length ? escapeXml(r.systems.join("; ")) : NOT_RECORDED}</p>`
      + `<p><strong>What happened:</strong> ${cell(r.facts.happened)}</p>`
      + `<p><strong>Effects:</strong> ${cell(r.facts.effects)}</p>`
      + `<p><strong>Measures:</strong> ${cell(r.facts.measures)}</p></td>`
      + `<td>${duties}</td><td>${escapeXml(r.outcome)}</td>`
      + `<td>${r.history.entries} entries, ${!r.history.ok ? "<strong>tamper check FAILED</strong>" : r.history.complete ? "tamper check passed" : "not fully chained, so not fully checked"}${
        r.history.head ? `<br/>latest hash ${escapeXml(r.history.head.slice(0, 16))}` : ""}</td></tr>`);
  }
  parts.push("</tbody></table>");
  parts.push("<p>Each history hash can be checked against the filing comments on the work item, and an exported history can be verified offline with scripts/verify-history.mjs.</p>");
  return { title, body: parts.join("\n"), count: rows.length };
}
