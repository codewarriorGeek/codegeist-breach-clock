/**
 * Incident-reporting regimes: laws that apply because of WHO the organisation is (a bank under
 * DORA, an essential entity under NIS2, a US-listed company, a HIPAA covered entity), not
 * because of where personal data lives. The privacy packs (packs.ts) answer "which laws follow
 * the data"; this module answers "which reporting duties follow the organisation".
 *
 * Each regime is data (regimes.json): stages, what each stage counts from, the period, the
 * article and its source. This module only does arithmetic on those fields:
 *   - hours from an instant;
 *   - calendar months (same day next month, clamped to the month's last day: never later than
 *     the legal end of the period, so the computed deadline is on the safe side);
 *   - US business days (weekends and US federal holidays skipped) ending at a cutoff time in a
 *     named time zone (SEC filings);
 *   - "N days after the end of the calendar year" (HIPAA breaches under 500 people);
 *   - a cap ("no later than 24 hours after awareness", DORA).
 *
 * Fail safe, as in the rest of Breach Clock: when the classification or determination time is
 * not recorded yet, the awareness time is used (the earliest possible start) and the clock says
 * so in `assumed`. A stage that counts from an earlier report counts from that report's filing
 * time once it is recorded, otherwise from the earlier report's deadline.
 *
 * Engineering aid, not legal advice.
 */

import REGIMES_DATA from "./regimes.json" with { type: "json" };
import {
  formatUtc, localDateTime, parseInstant, ummAlQura, type LocalDateTime, type UmmAlQuraDate,
} from "./clocks.js";

const HOUR_MS = 3_600_000;

/** One reporting stage of a regime. */
export interface RegimeStage {
  key: string;
  /** e.g. "initial notification". */
  label: string;
  /** "regulator" or "individuals" (who the stage informs, for wording and drafting). */
  audience: "regulator" | "individuals";
  /** Who receives it, in a few words (e.g. "HHS (OCR breach portal)"). */
  recipient: string;
  /** "awareness", "determination", or "stage:<key>" (filing of an earlier stage). */
  from: string;
  hours?: number;
  months?: number;
  business_days?: number;
  /** "HH:MM" local cutoff on the last business day (with `business_days`). */
  cutoff?: string;
  /** IANA zone of the business-day calendar and cutoff. */
  calendar_zone?: string;
  /** Days after 31 December of the year of awareness (HIPAA under 500). */
  days_after_year_end?: number;
  /** Upper bound counted from awareness ("and no later than 24 hours after ..."). */
  cap_hours_from_awareness?: number;
  /**
   * The cap does not apply when the determination itself came after it (DORA RTS 2025/301
   * Art. 5(2): classified more than 24 hours after awareness, due 4 hours after classification).
   */
  cap_unless_determined_after_cap?: boolean;
  /** Only when this many people or more are affected (null count = assume yes). */
  min_affected?: number;
  /** Only when fewer than this many people are affected (null count = assume no). */
  max_affected_below?: number;
  /** The deadline as the law words it. */
  rule: string;
  article: string;
  condition: string | null;
  source: string;
  verified: boolean;
}

/** One regime (law) in the organisation profile. */
export interface Regime {
  id: string;
  name: string;
  short_name: string;
  jurisdiction: string;
  instrument: string;
  /** Checkbox text on the settings page. */
  profile_label: string;
  /** Who the regime covers, with its article. */
  applies_to: string;
  /** What makes an incident reportable (e.g. "major ICT-related incident"). */
  incident_term: string;
  /** What the determination time means for this regime, or null if all stages count from awareness. */
  determination_term: string | null;
  /** True when only incidents involving personal data (or PHI) count. */
  needs_personal_data: boolean;
  regulator: string;
  regulator_url: string;
  stages: RegimeStage[];
  notes?: string;
}

/** A computed clock for one stage. Field names follow `BreachClock` where they overlap. */
export interface RegimeClock {
  /** `${regime}-${stage}`, unique per stage; used as the clock key with the audience. */
  pack_id: string;
  regime_id: string;
  stage: string;
  stage_label: string;
  law: string;
  audience: "regulator" | "individuals";
  recipient: string;
  hours: number | null;
  deadline_utc: string | null;
  rule: string;
  article: string;
  verified: boolean;
  condition: string | null;
  source: string;
  note?: string;
  deadline_label?: string;
  /** What the period counts from, in words. */
  counts_from: string;
  /** The instant the period counted from (UTC), or null. */
  basis_utc: string | null;
  /** Why the start time is an assumption ("determination", "previous-stage", "affected"), or null. */
  assumed: string | null;
  deadline_local: LocalDateTime | null;
  deadline_umm_al_qura: UmmAlQuraDate | null;
}

/** Facts for one incident. */
export interface RegimeFacts {
  /** When the organisation became aware of (or discovered) the incident. */
  awareAt: string | Date;
  /** Per regime id: when it was classified as major / determined material / determined reportable. */
  determinedAt?: Record<string, string | null | undefined>;
  /** Per clock key (`${pack_id}`): when that stage was filed. */
  filedAt?: Record<string, string | null | undefined>;
  /** Number of people affected, or null when not known yet. */
  affected?: number | null;
  /** True or false when known; regimes that need personal data are skipped when false. */
  personalData?: boolean | null;
}

export interface RegimeOptions {
  /** IANA zone for `deadline_local` (default "UTC"). */
  timeZone?: string;
  /** IANA zone whose calendar day is converted to Umm al-Qura (default "Asia/Riyadh"). */
  hijriTimeZone?: string;
}

const REGIMES: readonly Regime[] = deepFreeze(REGIMES_DATA.regimes as unknown as Regime[]);

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Every regime, in file order. */
export function loadRegimes(): readonly Regime[] {
  return REGIMES;
}

/** One regime by id. Throws RangeError for an unknown id. */
export function regimeById(id: string): Regime {
  const r = REGIMES.find((x) => x.id === id);
  if (!r) throw new RangeError(`Unknown regime: ${id}`);
  return r;
}

/** The regime and stage behind a clock key such as "eu-dora-initial", or null. */
export function regimeStageOf(packId: string): { regime: Regime; stage: RegimeStage } | null {
  for (const regime of REGIMES) {
    for (const stage of regime.stages) {
      if (`${regime.id}-${stage.key}` === packId) return { regime, stage };
    }
  }
  return null;
}

// --- calendars ------------------------------------------------------------------------------

/** "YYYY-MM-DD" of a UTC date. */
const ymd = (d: Date): string => d.toISOString().slice(0, 10);

function nthWeekday(year: number, month: number, weekday: number, n: number): Date {
  const first = new Date(Date.UTC(year, month, 1));
  const shift = (weekday - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(year, month, 1 + shift + (n - 1) * 7));
}

function lastWeekday(year: number, month: number, weekday: number): Date {
  const last = new Date(Date.UTC(year, month + 1, 0));
  const shift = (last.getUTCDay() - weekday + 7) % 7;
  return new Date(Date.UTC(year, month + 1, -shift));
}

/** Weekend dates move to the weekday federal employees observe (5 U.S.C. 6103(b); EO 11582). */
function observed(d: Date): Date {
  const day = d.getUTCDay();
  if (day === 6) return new Date(d.getTime() - 24 * HOUR_MS);
  if (day === 0) return new Date(d.getTime() + 24 * HOUR_MS);
  return d;
}

const holidayCache = new Map<number, Set<string>>();

/**
 * US federal holidays (5 U.S.C. 6103(a)) as observed, for one year: New Year's Day, Martin
 * Luther King Jr. Day, Washington's Birthday, Memorial Day, Juneteenth, Independence Day,
 * Labor Day, Columbus Day, Veterans Day, Thanksgiving, Christmas. Inauguration Day (Washington,
 * DC only) and one-off closures declared by executive order are not included.
 */
export function usFederalHolidays(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const days = [
    observed(new Date(Date.UTC(year, 0, 1))),
    nthWeekday(year, 0, 1, 3),
    nthWeekday(year, 1, 1, 3),
    lastWeekday(year, 4, 1),
    observed(new Date(Date.UTC(year, 5, 19))),
    observed(new Date(Date.UTC(year, 6, 4))),
    nthWeekday(year, 8, 1, 1),
    nthWeekday(year, 9, 1, 2),
    observed(new Date(Date.UTC(year, 10, 11))),
    nthWeekday(year, 10, 4, 4),
    observed(new Date(Date.UTC(year, 11, 25))),
  ];
  // New Year's Day of the next year observed on 31 December (a Friday) of this one.
  const nextNewYear = observed(new Date(Date.UTC(year + 1, 0, 1)));
  if (nextNewYear.getUTCFullYear() === year) days.push(nextNewYear);
  const set = new Set(days.filter((d) => d.getUTCFullYear() === year).map(ymd));
  holidayCache.set(year, set);
  return set;
}

/** True for Monday to Friday dates that are not US federal holidays. */
export function isUsBusinessDay(isoDate: string): boolean {
  const d = new Date(`${isoDate}T12:00:00Z`);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  return !usFederalHolidays(d.getUTCFullYear()).has(isoDate);
}

/** The calendar date ("YYYY-MM-DD") of an instant in a time zone. */
function zonedDate(instant: Date, timeZone: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** The UTC instant of a wall-clock date and time in a zone (two passes resolve DST edges). */
export function zonedInstant(isoDate: string, time: string, timeZone: string): Date {
  const [y, mo, d] = isoDate.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let guess = wall;
  for (let i = 0; i < 2; i += 1) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit",
    }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
    const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!);
    guess = wall - (asUtc - guess);
  }
  return new Date(guess);
}

/**
 * The Nth US business day after the date of `from` in `timeZone` (the day of the event is day
 * 0), at `cutoff` local time.
 */
export function addUsBusinessDays(from: Date, n: number, timeZone: string, cutoff: string): Date {
  let date = zonedDate(from, timeZone);
  let left = n;
  while (left > 0) {
    const next = new Date(`${date}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    date = ymd(next);
    if (isUsBusinessDay(date)) left -= 1;
  }
  return zonedInstant(date, cutoff, timeZone);
}

/** Same time on the same day `n` months later (UTC), clamped to the last day of that month. */
export function addMonths(from: Date, n: number): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + n;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(from.getUTCDate(), lastDay), from.getUTCHours(),
    from.getUTCMinutes(), from.getUTCSeconds()));
}

// --- clocks ---------------------------------------------------------------------------------

function periodText(s: RegimeStage): string {
  if (s.hours) return `${s.hours} hours`;
  if (s.months) return `${s.months} month${s.months > 1 ? "s" : ""}`;
  if (s.business_days) return `${s.business_days} business days`;
  if (s.days_after_year_end) return `${s.days_after_year_end} days after the end of the calendar year`;
  return "no fixed period";
}

/**
 * Clocks for one regime. Stages that depend on the number of people affected are included
 * when the count is unknown (fail safe) and skipped when the count rules them out.
 */
export function regimeClocks(regime: Regime | string, facts: RegimeFacts,
                             options: RegimeOptions = {}): RegimeClock[] {
  const r = typeof regime === "string" ? regimeById(regime) : regime;
  if (r.needs_personal_data && facts.personalData === false) return [];
  const aware = parseInstant(facts.awareAt);
  const timeZone = options.timeZone ?? "UTC";
  const hijriZone = options.hijriTimeZone ?? "Asia/Riyadh";
  const determinedRaw = facts.determinedAt?.[r.id];
  const determined = determinedRaw ? parseInstant(determinedRaw) : null;
  const affected = typeof facts.affected === "number" && facts.affected >= 0 ? facts.affected : null;
  const deadlines = new Map<string, Date | null>();
  const out: RegimeClock[] = [];

  for (const s of r.stages) {
    if (s.min_affected !== undefined && affected !== null && affected < s.min_affected) continue;
    if (s.max_affected_below !== undefined && (affected === null || affected >= s.max_affected_below)) continue;
    const key = `${r.id}-${s.key}`;
    let basis: Date | null = aware;
    let assumed: string | null = null;
    let countsFrom = "awareness";
    if (s.from === "determination") {
      countsFrom = r.determination_term || "determination";
      if (determined) basis = determined;
      else assumed = "determination";
    } else if (s.from.startsWith("stage:")) {
      const prev = s.from.slice(6);
      const prevKey = `${r.id}-${prev}`;
      const prevStage = r.stages.find((x) => x.key === prev);
      countsFrom = `filing of the ${prevStage ? prevStage.label : prev}`;
      const filed = facts.filedAt?.[prevKey];
      if (filed) basis = parseInstant(filed);
      else {
        basis = deadlines.get(prevKey) ?? null;
        assumed = "previous-stage";
      }
    }
    if (s.min_affected !== undefined && affected === null) assumed = assumed ?? "affected";

    let deadline: Date | null = null;
    if (basis) {
      if (s.hours) deadline = new Date(basis.getTime() + s.hours * HOUR_MS);
      else if (s.months) deadline = addMonths(basis, s.months);
      else if (s.business_days) {
        deadline = addUsBusinessDays(basis, s.business_days, s.calendar_zone || "America/New_York",
          s.cutoff || "17:30");
      } else if (s.days_after_year_end) {
        const year = Number(zonedDate(basis, s.calendar_zone || "UTC").slice(0, 4));
        const end = zonedInstant(`${year + 1}-01-01`, "00:00", s.calendar_zone || "UTC");
        deadline = new Date(end.getTime() + s.days_after_year_end * 24 * HOUR_MS - 60_000);
      }
    }
    if (deadline && s.cap_hours_from_awareness) {
      const cap = new Date(aware.getTime() + s.cap_hours_from_awareness * HOUR_MS);
      const lateDetermination = s.cap_unless_determined_after_cap && determined && determined > cap;
      if (cap < deadline && !lateDetermination) deadline = cap;
    }
    deadlines.set(key, deadline);

    const notes: string[] = [];
    if (s.condition) notes.push(`Condition: ${s.condition}`);
    if (assumed === "determination") {
      notes.push(`Counted from awareness until the time you ${r.determination_term || "made the determination"} is recorded (fail safe: the earliest possible start).`);
    } else if (assumed === "previous-stage") {
      notes.push(`Counted from the deadline of the ${countsFrom.replace("filing of the ", "")} until its filing time is recorded; it moves earlier if you file earlier.`);
    } else if (assumed === "affected") {
      notes.push("The number of people affected is not recorded, so this duty is assumed to apply.");
    }
    if (s.business_days) notes.push(`Business days skip weekends and US federal holidays; the deadline is the ${s.cutoff || "17:30"} ${s.calendar_zone || "America/New_York"} filing cutoff.`);
    if (s.months) notes.push("A month is counted to the same date in the next month (earlier date if that month is shorter).");

    out.push({
      pack_id: key, regime_id: r.id, stage: s.key, stage_label: s.label, law: r.short_name,
      audience: s.audience, recipient: s.recipient,
      hours: s.hours ?? null,
      deadline_utc: deadline ? formatUtc(deadline) : null,
      rule: s.rule, article: s.article, verified: s.verified, condition: s.condition,
      source: s.source,
      ...(notes.length ? { note: notes.join(" ") } : {}),
      ...(deadline ? {} : { deadline_label: periodText(s) === "no fixed period" ? "no fixed period" : `${periodText(s)} after the ${countsFrom}` }),
      counts_from: countsFrom,
      basis_utc: basis ? formatUtc(basis) : null,
      assumed,
      deadline_local: deadline ? localDateTime(deadline, timeZone) : null,
      deadline_umm_al_qura: deadline ? ummAlQura(deadline, hijriZone) : null,
    });
  }
  return out;
}

/** Clocks for every regime in the organisation profile, in profile order. */
export function profileClocks(regimeIds: readonly string[], facts: RegimeFacts,
                              options: RegimeOptions = {}): RegimeClock[] {
  return regimeIds.flatMap((id) => regimeClocks(id, facts, options));
}
