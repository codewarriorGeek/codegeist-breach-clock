/**
 * Pure helpers for the conversation: which Data Map systems the issue text names, and what a
 * person's reply to the confirmation question means. No model reads the issue: the only use
 * of the issue text is a whole-word match on system names, so nothing written in a ticket
 * can change what the agent does.
 */
import { zonedToUtc } from "./core.js";

/** Words a system can be recognised by: its full name, the part before "(", and the part inside. */
function namesFor(system) {
  const names = new Set([system.name]);
  const m = /^(.*?)\s*\((.*?)\)\s*$/.exec(system.name);
  if (m) {
    if (m[1].trim()) names.add(m[1].trim());
    if (m[2].trim()) names.add(m[2].trim());
  }
  // "Core banking ledger" is also recognised as "Core banking".
  const words = (m ? m[1] : system.name).trim().split(/\s+/);
  if (words.length >= 3) names.add(words.slice(0, -1).join(" "));
  return [...names].filter((n) => n.length >= 2);
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Systems whose name appears in the text as whole words, with the words that matched.
 * Returns [{ id, name, matched }].
 */
export function suggestSystems(systems, text) {
  const haystack = String(text || "");
  const found = [];
  for (const s of systems) {
    const hit = namesFor(s).find((n) =>
      new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(n)}($|[^\\p{L}\\p{N}])`, "iu").test(haystack));
    if (hit) found.push({ id: s.id, name: s.name, matched: hit });
  }
  return found;
}

const AWARE = /\baware(?:\s+(?:at|on|since))?\s+(\d{4}-\d{2}-\d{2})(?:\s+|T)(\d{1,2}:\d{2})\b/i;

/**
 * Read a reply to the confirmation question. Accepted forms (any order, any case):
 *   "confirm" / "yes" / "ok"          keep the proposed systems and time
 *   "1, 3" or "systems 1 3"           the affected systems by number
 *   "systems none"                    no Data Map system is affected
 *   "aware 2026-12-05 14:30"          the time you became aware, in the settings time zone
 *   "no personal data"                no clock should run
 *   "cancel" / "stop"                 leave everything as it is
 * Returns { kind: "cancel" } | { kind: "invalid", reason } |
 *   { kind: "answer", personalData, systemIds, awareAt } (systemIds/awareAt null = keep proposal).
 */
export function parseReply(text, { systems, timeZone, now = new Date() }) {
  const raw = String(text || "").trim();
  if (!raw) return { kind: "invalid", reason: "The reply was empty." };
  if (raw.length > 500) return { kind: "invalid", reason: "The reply is too long. Answer in one short line." };
  // The whole reply must be made of the accepted forms: any other word (for example "not",
  // "can't", "but", "around") makes it unreadable, so a refusal is never taken as a confirmation.
  let rest = raw.toLowerCase().replace(/[.!]+$/, "").trim();
  if (/^(cancel|stop|abort)\b/.test(rest)) return { kind: "cancel" };
  if (/^no personal data$/.test(rest)) {
    return { kind: "answer", personalData: false, systemIds: null, awareAt: null };
  }

  let awareAt = null;
  const m = AWARE.exec(raw);
  if (m) {
    const [hh, mm] = m[2].split(":");
    let when;
    try {
      when = zonedToUtc(m[1], `${hh.padStart(2, "0")}:${mm}`, timeZone);
    } catch (e) {
      return { kind: "invalid", reason: e.message };
    }
    if (Number.isNaN(when.getTime())) return { kind: "invalid", reason: `"${m[1]} ${m[2]}" is not a valid date and time.` };
    if (Number(m[1].slice(0, 4)) < 2000 || when.getTime() < now.getTime() - 5 * 365 * 86_400_000) {
      return { kind: "invalid", reason: "That time is more than five years ago. Check the date." };
    }
    if (when.getTime() > now.getTime() + 5 * 60_000) {
      return { kind: "invalid", reason: "The time you became aware cannot be in the future." };
    }
    awareAt = when.toISOString();
    rest = rest.replace(new RegExp(AWARE.source, "i"), " ");
  }

  let systemIds = null;
  if (/\bsystems?\s*:?\s*none\b/.test(rest)) {
    systemIds = [];
    rest = rest.replace(/\bsystems?\s*:?\s*none\b/, " ");
  } else {
    const numbers = rest.match(/\b\d{1,2}\b/g);
    if (numbers) {
      const picked = [];
      for (const n of numbers) {
        const i = Number(n);
        if (i < 1 || i > systems.length) {
          return { kind: "invalid", reason: `There is no system number ${i}. Use 1 to ${systems.length}.` };
        }
        const id = systems[i - 1].id;
        if (!picked.includes(id)) picked.push(id);
      }
      systemIds = picked;
      rest = rest.replace(/\b\d{1,2}\b/g, " ");
    }
  }

  const CONFIRM = /\b(confirm(ed)?|yes|ok(ay)?|correct|agreed?|looks good)\b/g;
  const confirmed = CONFIRM.test(rest);
  const leftover = rest.replace(CONFIRM, " ").replace(/\b(systems?|and|please)\b/g, " ").replace(/[\s,;:.!]+/g, "");
  if (leftover) {
    return { kind: "invalid", reason: "I could not read that reply: use only the forms below, with no other words." };
  }
  if (!confirmed && systemIds === null && awareAt === null) {
    return { kind: "invalid", reason: "I could not read that reply." };
  }
  return { kind: "answer", personalData: true, systemIds, awareAt };
}
