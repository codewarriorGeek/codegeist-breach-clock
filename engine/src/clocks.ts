/**
 * Breach-notification clocks: deadlines computed from the time an incident was discovered
 * (the "time of awareness") and the in-scope law packs.
 *
 * The audience, hours, rule, article, verified, note and deadline_label fields reproduce
 * `clocks()` in Amanah's scripts/log_sampler.py exactly, including the Saudi PDPL
 * `deadline_gregorian` and `deadline_hijri` labels (Riyadh, UTC+3). On top of that every
 * fixed deadline is given in a caller-chosen IANA time zone and as an Umm al-Qura
 * (Hijri) date, using the platform's Intl calendar "islamic-umalqura".
 *
 * Only pack data is used: a law without a fixed number of hours gets no computed
 * deadline (its worded rule is returned instead).
 */

import { inForceStatus, type Resolution } from "./jurisdiction.js";
import { packById, type BreachDuty, type Pack } from "./packs.js";
import { pyGet, pyStr, truthy } from "./py.js";

/** Label used (as in Amanah's log sampler) when a law sets no fixed number of hours. */
export const PER_PACK = "per pack, see skill";
/** Audiences, in output order. */
export const AUDIENCES = ["regulator", "individuals"] as const;
export type Audience = (typeof AUDIENCES)[number];

const HOUR_MS = 3_600_000;
const RIYADH_OFFSET_MS = 3 * HOUR_MS;   // Saudi Arabia observes no daylight saving time

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
  "September", "October", "November", "December"] as const;

/** Umm al-Qura month names, transliterated as in the `hijridate` library Amanah uses. */
export const HIJRI_MONTHS_EN = ["Muharram", "Safar", "Rabi' al-Awwal", "Rabi' al-Thani",
  "Jumada al-Ula", "Jumada al-Akhirah", "Rajab", "Sha'ban", "Ramadan", "Shawwal",
  "Dhu al-Qa'dah", "Dhu al-Hijjah"] as const;
/** Umm al-Qura month names in Arabic, as in the `hijridate` library. */
export const HIJRI_MONTHS_AR = ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى",
  "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"] as const;

/** A wall-clock time in an IANA time zone. */
export interface LocalDateTime {
  time_zone: string;
  /** ISO 8601 local time with offset, e.g. "2026-11-09T06:10:00+03:00". */
  iso: string;
  /** UTC offset at that instant, e.g. "+03:00", "-07:00", "+05:45". */
  utc_offset: string;
  /** e.g. "09 November 2026, 06:10 Asia/Riyadh (UTC+3)". */
  label: string;
}

/** A date in the Umm al-Qura calendar. */
export interface UmmAlQuraDate {
  /** The time zone whose local calendar day was converted. */
  time_zone: string;
  /** e.g. "1448-05-19". */
  iso: string;
  year: number;
  month: number;
  day: number;
  month_name: string;
  month_name_ar: string;
  /** e.g. "1448-05-19 (19 Jumada al-Ula 1448 AH / 19 جمادى الأولى 1448 هـ)". */
  label: string;
  /** The Gregorian calendar day that was converted ("YYYY-MM-DD"). */
  gregorian: string;
  /**
   * True when the day lies in UMM_AL_QURA_CROSS_CHECKED, where the runtime's Intl
   * calendar was verified day by day against the Python `hijridate` tables Amanah uses.
   */
  cross_checked: boolean;
}

/**
 * Gregorian days (1 Muharram 1420 to 29 Dhu al-Hijjah 1450 AH) on which Node's Intl
 * "islamic-umalqura" calendar (ICU 78) was checked to agree with `hijridate` on every
 * day. Outside this range the two tables differ by a day on some dates; see the README.
 */
export const UMM_AL_QURA_CROSS_CHECKED = Object.freeze({ from: "1999-04-17", to: "2029-05-13" });

/** One notification clock for one law and one audience. */
export interface BreachClock {
  pack_id: string;
  law: string;
  audience: Audience;
  /** Fixed hours from awareness, or null when the pack sets none. */
  hours: number | null;
  /** Deadline in UTC ("YYYY-MM-DDTHH:MM:SSZ"), or null without fixed hours. */
  deadline_utc: string | null;
  /** The deadline as worded in the pack. */
  rule: string;
  article: string;
  verified: boolean;
  /** "Condition: ..." plus a commencement warning for a law not yet fully in force. */
  note?: string;
  /** PER_PACK when there are no fixed hours. */
  deadline_label?: string;
  /** Saudi PDPL only (Python parity): Riyadh wall-clock label. */
  deadline_gregorian?: string;
  /** Saudi PDPL only (Python parity): Umm al-Qura label of the Riyadh date. */
  deadline_hijri?: string;
  /** Pack condition text for this duty, or null. */
  condition: string | null;
  /** Source URL of the duty, or null. */
  source: string | null;
  /** Deadline in the requested time zone, or null without fixed hours. */
  deadline_local: LocalDateTime | null;
  /** Umm al-Qura date of the deadline (in `hijriTimeZone`), or null without fixed hours. */
  deadline_umm_al_qura: UmmAlQuraDate | null;
}

/** Options for clock computation. */
export interface ClockOptions {
  /** IANA time zone for `deadline_local` (default "UTC"). */
  timeZone?: string;
  /** IANA time zone whose calendar day is converted to Umm al-Qura (default "Asia/Riyadh"). */
  hijriTimeZone?: string;
  /** ISO date for the commencement check of phased laws (default: the discovery date, UTC). */
  today?: string | null;
}

// --- time parsing and formatting -----------------------------------------------------------

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Parse an instant. Strings must be ISO 8601 with an explicit "Z" or UTC offset (a time
 * without a zone is ambiguous and rejected). Fractions beyond milliseconds are truncated.
 * @throws RangeError for anything else
 */
export function parseInstant(value: string | Date): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new RangeError("invalid Date");
    return new Date(value.getTime());
  }
  const m = INSTANT.exec(value.trim());
  if (!m) {
    throw new RangeError(`expected an ISO 8601 time with a UTC offset: ${JSON.stringify(value)}`);
  }
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as number[];
  const s = Number(m[6] ?? 0);
  const ms = Number(((m[7] ?? "") + "000").slice(0, 3));
  let offsetMin = 0;
  const zone = (m[8] as string).toUpperCase();
  if (zone !== "Z") {
    const digits = zone.replace(":", "");
    offsetMin = (zone[0] === "-" ? -1 : 1) * (Number(digits.slice(1, 3)) * 60 + Number(digits.slice(3, 5)));
  }
  if (mo! < 1 || mo! > 12 || d! < 1 || d! > 31 || h! > 23 || mi! > 59 || s > 59
      || Math.abs(offsetMin) >= 24 * 60) {
    throw new RangeError(`time out of range: ${JSON.stringify(value)}`);
  }
  const probe = new Date(Date.UTC(2000, mo! - 1, d!));
  probe.setUTCFullYear(y!);
  if (probe.getUTCMonth() !== mo! - 1) throw new RangeError(`no such date: ${JSON.stringify(value)}`);
  const utc = probe.getTime() + ((h! * 60 + mi!) * 60 + s) * 1000 + ms - offsetMin * 60_000;
  return new Date(utc);
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

function floorSeconds(ms: number): number {
  return Math.floor(ms / 1000) * 1000;
}

/** "YYYY-MM-DDTHH:MM:SSZ" (fractions of a second dropped, as Python's strftime). */
export function formatUtc(instant: Date): string {
  const t = new Date(floorSeconds(instant.getTime()));
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
    + `T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}Z`;
}

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = wallFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", era: "short",
    });
    wallFormatters.set(timeZone, f);
  }
  return f;
}

interface Wall { year: number; month: number; day: number; hour: number; minute: number; second: number }

function wallTime(instant: Date, timeZone: string): Wall {
  const parts: Record<string, string> = {};
  for (const p of wallFormatter(timeZone).formatToParts(instant)) parts[p.type] = p.value;
  let year = Number(parts.year);
  if (parts.era && /^B/i.test(parts.era)) year = 1 - year;
  return { year, month: Number(parts.month), day: Number(parts.day),
           hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second) };
}

function wallFromShift(instant: Date, shiftMs: number): Wall {
  const t = new Date(instant.getTime() + shiftMs);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate(),
           hour: t.getUTCHours(), minute: t.getUTCMinutes(), second: t.getUTCSeconds() };
}

function offsetSeconds(instant: Date, wall: Wall): number {
  const asUtc = new Date(Date.UTC(2000, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second));
  asUtc.setUTCFullYear(wall.year);
  return Math.round((asUtc.getTime() - floorSeconds(instant.getTime())) / 1000);
}

function formatOffset(seconds: number, style: "iso" | "short"): string {
  const sign = seconds < 0 ? "-" : "+";
  const abs = Math.abs(seconds);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  if (style === "iso") return `${sign}${pad(h)}:${pad(m)}${s ? `:${pad(s)}` : ""}`;
  return `${sign}${h}${m || s ? `:${pad(m)}` : ""}${s ? `:${pad(s)}` : ""}`;
}

function wallLabel(w: Wall, zoneText: string): string {
  return `${pad(w.day)} ${MONTHS[w.month - 1]} ${pad(w.year, 4)}, ${pad(w.hour)}:${pad(w.minute)} ${zoneText}`;
}

/**
 * Wall-clock time of an instant in an IANA time zone (daylight saving time aware).
 * @throws RangeError for an unknown time zone
 */
export function localDateTime(instant: Date, timeZone: string): LocalDateTime {
  const t = new Date(floorSeconds(instant.getTime()));
  const w = wallTime(t, timeZone);
  const off = offsetSeconds(t, w);
  const iso = `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}T${pad(w.hour)}:${pad(w.minute)}`
    + `:${pad(w.second)}${formatOffset(off, "iso")}`;
  return { time_zone: timeZone, iso, utc_offset: formatOffset(off, "iso"),
           label: wallLabel(w, `${timeZone} (UTC${formatOffset(off, "short")})`) };
}

const UMALQURA = new Map<string, Intl.DateTimeFormat>();

function hijriParts(instant: Date, timeZone: string): { year: number; month: number; day: number } {
  let f = UMALQURA.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
      timeZone, calendar: "islamic-umalqura", numberingSystem: "latn",
      year: "numeric", month: "numeric", day: "numeric",
    });
    if (f.resolvedOptions().calendar !== "islamic-umalqura") {
      throw new RangeError("this runtime's Intl has no islamic-umalqura calendar");
    }
    UMALQURA.set(timeZone, f);
  }
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(instant)) parts[p.type] = p.value;
  return { year: Number(parts.year ?? parts.relatedYear), month: Number(parts.month),
           day: Number(parts.day) };
}

function hijriDate(year: number, month: number, day: number, timeZone: string,
                   gregorian: string): UmmAlQuraDate {
  const iso = `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
  const checked = gregorian >= UMM_AL_QURA_CROSS_CHECKED.from
    && gregorian <= UMM_AL_QURA_CROSS_CHECKED.to;
  const en = HIJRI_MONTHS_EN[month - 1] as string;
  const ar = HIJRI_MONTHS_AR[month - 1] as string;
  return { time_zone: timeZone, iso, year, month, day, month_name: en, month_name_ar: ar,
           label: `${iso} (${day} ${en} ${year} AH / ${day} ${ar} ${year} هـ)`,
           gregorian, cross_checked: checked };
}

/**
 * Umm al-Qura date of the calendar day an instant falls on in `timeZone`.
 * @throws RangeError for an unknown time zone
 */
export function ummAlQura(instant: Date, timeZone = "Asia/Riyadh"): UmmAlQuraDate {
  const { year, month, day } = hijriParts(instant, timeZone);
  const w = wallTime(instant, timeZone);
  return hijriDate(year, month, day, timeZone, `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`);
}

/** Umm al-Qura date of a Gregorian calendar date ("YYYY-MM-DD"). */
export function ummAlQuraFromGregorian(isoDate: string): UmmAlQuraDate {
  const noon = parseInstant(`${isoDate}T12:00:00Z`);
  const { year, month, day } = hijriParts(noon, "UTC");
  return hijriDate(year, month, day, "UTC", isoDate);
}

// --- clocks --------------------------------------------------------------------------------

function str(value: unknown): string {
  return pyStr(value);
}

/**
 * Notification clocks for one law pack: regulator first, then individuals (a duty missing
 * from the pack is skipped).
 */
export function breachClocks(pack: Pack, discoveredAt: string | Date,
                             options: ClockOptions = {}): BreachClock[] {
  const detected = parseInstant(discoveredAt);
  const timeZone = options.timeZone ?? "UTC";
  const hijriZone = options.hijriTimeZone ?? "Asia/Riyadh";
  wallFormatter(timeZone);   // fail fast on an unknown time zone
  const breach = pack.breach_notification || {};
  // Difference from the Python log sampler: commencement is judged on the day the breach
  // was discovered (UTC), not on today's date, so a past incident gets the law in force then.
  const inForce = inForceStatus(pack, options.today ?? detected.toISOString().slice(0, 10));
  const out: BreachClock[] = [];
  for (const audience of AUDIENCES) {
    const spec = (breach[audience] || {}) as BreachDuty;
    if (!truthy(spec)) continue;
    const hours = (pyGet(spec, "hours", null) as number | null);
    const clock: BreachClock = {
      pack_id: pack.id, law: pack.short_name, audience, hours, deadline_utc: null,
      rule: str(pyGet(spec, "deadline", "")), article: str(pyGet(spec, "article", "")),
      verified: truthy(spec.verified),
      condition: (pyGet(spec, "condition", null) as string | null),
      source: (pyGet(spec, "source", null) as string | null),
      deadline_local: null, deadline_umm_al_qura: null,
    };
    if (truthy(hours)) {
      const deadline = new Date(detected.getTime() + (hours as number) * HOUR_MS);
      clock.deadline_utc = formatUtc(deadline);
      if (pack.id === "sa-pdpl") {
        const riyadh = wallFromShift(deadline, RIYADH_OFFSET_MS);
        clock.deadline_gregorian = wallLabel(riyadh, "Asia/Riyadh (UTC+3)");
        const h = hijriParts(new Date(Date.UTC(riyadh.year, riyadh.month - 1, riyadh.day, 12)), "UTC");
        const day = `${pad(riyadh.year, 4)}-${pad(riyadh.month)}-${pad(riyadh.day)}`;
        clock.deadline_hijri = hijriDate(h.year, h.month, h.day, "Asia/Riyadh", day).label;
      }
      clock.deadline_local = localDateTime(deadline, timeZone);
      clock.deadline_umm_al_qura = ummAlQura(deadline, hijriZone);
    } else {
      clock.deadline_label = PER_PACK;
    }
    const notes: string[] = [];
    if (truthy(spec.condition)) notes.push(`Condition: ${str(spec.condition)}`);
    if (inForce && inForce.label !== "in force") {
      notes.push(`${pack.short_name} is ${inForce.label} `
        + `(full commencement ${inForce.full_commencement}).`);
    }
    if (notes.length > 0) clock.note = notes.join(" ");
    out.push(clock);
  }
  return out;
}

/** Input for `computeBreachClocks`. */
export interface BreachClockRequest extends ClockOptions {
  /** When the controller became aware of the breach (ISO 8601 with offset, or a Date). */
  discoveredAt: string | Date;
  /** In-scope laws: pack objects or pack ids (e.g. from `resolve().applicable_packs`). */
  packs: readonly (Pack | string)[];
}

/** Notification clocks for every in-scope law, in the order given. */
export function computeBreachClocks(request: BreachClockRequest): BreachClock[] {
  return request.packs.flatMap((p) => breachClocks(typeof p === "string" ? packById(p) : p,
                                                   request.discoveredAt, request));
}

/** Clocks for the laws a `resolve()` call found applicable. */
export function clocksForResolution(resolution: Resolution, discoveredAt: string | Date,
                                    options: ClockOptions = {}): BreachClock[] {
  return computeBreachClocks({ ...options, discoveredAt,
                               packs: resolution.applicable_packs.map((p) => p.id) });
}

/** Where a clock stands relative to `now`. */
export interface ClockState {
  /**
   * "no-fixed-deadline" without fixed hours; otherwise "overdue" once the deadline passed,
   * "due-6h" within 6 hours, "due-24h" within 24 hours, else "running".
   */
  state: "no-fixed-deadline" | "running" | "due-24h" | "due-6h" | "overdue";
  /** Milliseconds until the deadline (negative when overdue), or null. */
  remaining_ms: number | null;
}

/** Status of a clock at `now` (drives T-24 h and T-6 h reminders and lozenges). */
export function clockState(clock: Pick<BreachClock, "deadline_utc">,
                           now: string | Date = new Date()): ClockState {
  if (!clock.deadline_utc) return { state: "no-fixed-deadline", remaining_ms: null };
  const remaining = parseInstant(clock.deadline_utc).getTime() - parseInstant(now).getTime();
  let state: ClockState["state"] = "running";
  if (remaining <= 0) state = "overdue";
  else if (remaining <= 6 * HOUR_MS) state = "due-6h";
  else if (remaining <= 24 * HOUR_MS) state = "due-24h";
  return { state, remaining_ms: remaining };
}

/** The clock with the earliest fixed deadline, or null when none has fixed hours. */
export function earliestClock(clocks: readonly BreachClock[]): BreachClock | null {
  let best: BreachClock | null = null;
  for (const c of clocks) {
    if (c.deadline_utc && (!best || c.deadline_utc < (best.deadline_utc as string))) best = c;
  }
  return best;
}
