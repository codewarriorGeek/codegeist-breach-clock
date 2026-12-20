/**
 * Tamper-evident history. Every history entry carries `prev` (the hash of the entry before it)
 * and `hash` = SHA-256 of {prev, at, what}. The account ID in `by` is shown but deliberately
 * not hashed: when an Atlassian account is closed the app must erase it (personal data
 * reporting, privacy.js), and erasing it must not break the chain. Changing, removing or reordering any entry
 * breaks every hash after it. The filing comment on the issue quotes the latest hash, so the
 * Jira comment (whose edits Jira itself records) anchors the history held in app storage.
 *
 * When the history is trimmed to its newest entries, the first kept entry still names the hash
 * of the one before it, so what is kept stays checkable. scripts/verify-history.mjs checks an
 * exported history offline with the same rule.
 */
import { createHash } from "node:crypto";

export const GENESIS = "0".repeat(64);

/** The hash of one entry, given the hash before it. */
export function entryHash(prev, e) {
  return createHash("sha256")
    .update(JSON.stringify({ prev, at: e.at, what: e.what }))
    .digest("hex");
}

/** A new entry chained to the history so far. */
export function chained(audit, entry) {
  const last = audit.length ? audit[audit.length - 1] : null;
  const prev = last ? (last.hash || entryHash(last.prev || GENESIS, last)) : GENESIS;
  return { ...entry, prev, hash: entryHash(prev, entry) };
}

/** `later` entries re-chained after `prior` (used when a clock restarts after a reset). */
export function continueChain(prior = [], later = []) {
  const out = [...prior];
  for (const e of later) out.push(chained(out, { at: e.at, by: e.by ?? null, what: e.what }));
  return out;
}

/**
 * Check a history. Entries written before chaining existed (no hash) are counted as
 * "unchained" and skipped at the start only; a gap later is a break.
 * @returns { ok, complete, entries, chained, unchained, brokenAt (index or null), head (latest hash or null) }
 * `complete` is true only when every entry is chained and the chain holds: a history with no
 * hashes at all is not broken, but it is not checked either, and must not be shown as passed.
 */
export function verifyHistory(audit = []) {
  let i = 0;
  while (i < audit.length && !audit[i].hash) i += 1;
  const unchained = i;
  let prev = i < audit.length ? audit[i].prev : null;
  for (; i < audit.length; i += 1) {
    const e = audit[i];
    if (!e.hash || e.prev !== prev || entryHash(e.prev, e) !== e.hash) {
      return { ok: false, complete: false, entries: audit.length, chained: i - unchained, unchained, brokenAt: i, head: null };
    }
    prev = e.hash;
  }
  return { ok: true, complete: audit.length > 0 && unchained === 0, entries: audit.length, chained: audit.length - unchained, unchained, brokenAt: null,
    head: audit.length && audit[audit.length - 1].hash ? audit[audit.length - 1].hash : null };
}
