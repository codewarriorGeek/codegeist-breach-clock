/**
 * Facts for the reporting duties that follow the organisation profile (DORA, NIS2, SEC 8-K,
 * HIPAA, CERT-In, NYDFS): whether an incident is reportable under each, when it was classified
 * or determined, and how many people are affected. Pure: unit tested in test/regimes.test.js.
 */
import { REGIME_CHOICES, zonedToUtc } from "./core.js";
import { withAudit } from "./readiness.js";

/** Validate and apply regime facts to an incident record; returns the new record with an audit line. */
export function applyRegimeFacts(incident, payload, settings, by) {
  const lines = [];
  let next = { ...incident };
  if (payload.regimeId !== undefined) {
    const id = String(payload.regimeId);
    if (!(settings.regimes || []).includes(id)) throw new Error("That reporting duty is not in the organisation profile");
    const name = REGIME_CHOICES.find((r) => r.id === id)?.name || id;
    const prev = (incident.regimes || {})[id] || {};
    const entry = { ...prev };
    if (payload.reportable !== undefined) {
      entry.reportable = payload.reportable === null ? null : Boolean(payload.reportable);
      lines.push(entry.reportable === null ? `${name}: reportability back to undecided (fail safe)`
        : `${name}: recorded as ${entry.reportable ? "reportable" : "not reportable"}`);
    }
    if (payload.determinedDate !== undefined) {
      if (!payload.determinedDate) {
        entry.determinedAt = null;
        lines.push(`${name}: determination time cleared`);
      } else {
        const at = zonedToUtc(payload.determinedDate, payload.determinedTime, settings.timeZone);
        if (at.getTime() > Date.now() + 5 * 60_000) throw new Error("The determination time cannot be in the future");
        if (at.getTime() < new Date(incident.awareAt).getTime() - 60_000) {
          throw new Error("The determination time cannot be before the time of awareness");
        }
        entry.determinedAt = at.toISOString();
        entry.reportable = true;
        lines.push(`${name}: determined at ${entry.determinedAt.slice(0, 16).replace("T", " ")} UTC`);
      }
    }
    next.regimes = { ...(incident.regimes || {}), [id]: entry };
  }
  if (payload.affected !== undefined) {
    if (payload.affected === null || payload.affected === "") {
      next.affected = null;
      lines.push("People affected: cleared");
    } else {
      const n = Number(payload.affected);
      if (!Number.isInteger(n) || n < 0 || n > 1e10) throw new Error("People affected must be a whole number");
      next.affected = n;
      lines.push(`People affected: ${n}`);
    }
  }
  if (lines.length === 0) throw new Error("Nothing to record");
  return withAudit(next, by, lines.join("; "));
}

