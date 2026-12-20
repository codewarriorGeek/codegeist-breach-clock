/**
 * Four-eyes approval of notice drafts. A second person (not the one who made the draft)
 * approves it; the approval is bound to the draft (its page and time) and to the facts it was
 * built from, so it lapses when the draft is redone or the facts change. With "require
 * approval" on in settings, Mark filed is refused until a current approval exists.
 * Pure functions: unit tested in test/approvals.test.js.
 */
import { factsFingerprint } from "./readiness.js";

/** The approval state of one draft: { status: "none" | "approved" | "stale", approval } */
export function approvalState(incident, settings, key) {
  const a = (incident.approvals || {})[key];
  const d = (incident.drafts || {})[key];
  if (!a) return { status: "none", approval: null };
  const current = d && a.draftAt === (d.at || null) && a.pageId === (d.pageId || null)
    && a.fingerprint === factsFingerprint(incident, settings);
  return { status: current ? "approved" : "stale", approval: a };
}

/** Record an approval. Throws when there is no draft or the approver made it. */
export function approve(incident, settings, key, by, at = new Date()) {
  const d = (incident.drafts || {})[key];
  if (!d) throw new Error("There is no draft of this notice to approve yet");
  if (!by) throw new Error("Only a signed-in person can approve a draft");
  if (!d.by) throw new Error("This draft has no named author (it was made without a signed-in person), so a second pair of eyes cannot be shown. Draft it again from the panel, then ask a second person to approve it.");
  if (d.by === by) throw new Error("The person who made the draft cannot approve it: ask a second person (four-eyes rule)");
  return { ...incident, approvals: { ...(incident.approvals || {}), [key]: {
    by, at: at.toISOString(), pageId: d.pageId || null, draftAt: d.at || null,
    fingerprint: factsFingerprint(incident, settings),
  } } };
}

/** Throws when settings require approval and this notice has no current one. */
export function requireApprovalToFile(incident, settings, key) {
  if (!settings.requireApproval) return;
  const st = approvalState(incident, settings, key);
  if (st.status === "approved") return;
  throw new Error(st.status === "stale"
    ? "The approval is out of date (the draft or the facts changed after it). A second person must approve the current draft before it is marked filed."
    : "Your settings require a second person to approve the draft before it is marked filed (four-eyes rule). Draft the notice, then ask a colleague to approve it.");
}
