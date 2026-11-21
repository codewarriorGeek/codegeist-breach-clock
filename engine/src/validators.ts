/**
 * Checksum and format validators for personal identifiers. Pure functions, no I/O.
 * Port of amanah_scan/validators.py.
 *
 * Deliberate difference from the Python original: only ASCII digits 0-9 count as digits.
 * Arabic-Indic (U+0660-0669) and Extended Arabic-Indic (U+06F0-06F9) digits are folded to
 * ASCII first, so Arabic input works; digits from any other script are rejected. (Python's
 * `\d` and `int()` accept every Unicode digit, which let "٩٠٠-12-3456" pass the SSN area
 * rule and left non-ASCII digits in normalised phone numbers.) Strings are indexed by code point.
 */

import { PY_SPACE, codePoints, lookupTable, pyStrip } from "./py.js";

const D = "[0-9]";
const ASCII_DIGIT = /^[0-9]$/;
const ARABIC_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/gu;

/**
 * Replace Arabic-Indic (٠-٩) and Extended Arabic-Indic (۰-۹) digits with ASCII 0-9.
 * Every validator applies this first; other scripts' digits stay as they are and fail.
 */
export function foldArabicDigits(value: string): string {
  return value.replace(ARABIC_DIGITS, (ch) => String((ch.codePointAt(0) as number) & 0x0f));
}

function digitValue(char: string): number {
  if (!ASCII_DIGIT.test(char)) {
    throw new RangeError(`invalid digit: ${JSON.stringify(char)}`);
  }
  return Number(char);
}

function base36Value(char: string): number {
  if (ASCII_DIGIT.test(char)) return Number(char);
  const code = char.charCodeAt(0);
  if (char.length === 1 && code >= 65 && code <= 90) return code - 55;
  if (char.length === 1 && code >= 97 && code <= 122) return code - 87;
  throw new RangeError(`invalid base-36 character: ${JSON.stringify(char)}`);
}
const full = (pattern: string): RegExp => new RegExp(`^(?:${pattern})$`, "u");
const SPACES_AND_DASHES = new RegExp(`[${PY_SPACE}-]`, "gu");
const SPACES = new RegExp(`[${PY_SPACE}]`, "gu");

const SAUDI_ID = full(`[12]${D}{9}`);
const SA_IBAN = full(`SA${D}{2}[0-9A-Z]{20}`);
const SA_MOBILE = full(`(?:\\+966|00966|0)(5${D}{8})`);

function digits(value: string): number[] {
  return codePoints(value).map(digitValue);
}

/** Luhn-style sum: digits at even 0-based indices are doubled and their digits summed. */
function saudiIdSum(value: string): number {
  let total = 0;
  digits(value).forEach((digit, index) => {
    if (index % 2 === 0) {
      const doubled = digit * 2;
      total += Math.floor(doubled / 10) + (doubled % 10);
    } else {
      total += digit;
    }
  });
  return total;
}

/** Check digit for the first nine digits of a Saudi National ID or Iqama. Throws on bad input. */
export function saudiIdCheckDigit(firstNine: string): number {
  firstNine = foldArabicDigits(firstNine);
  const cps = codePoints(firstNine);
  if (cps.length !== 9 || !cps.every((c) => ASCII_DIGIT.test(c))) {
    throw new RangeError("expected exactly nine digits");
  }
  return (10 - (saudiIdSum(firstNine) % 10)) % 10;
}

/** True for a 10-digit National ID (1...) or Iqama (2...) with a valid check digit. */
export function isValidSaudiId(value: string): boolean {
  value = foldArabicDigits(value);
  return SAUDI_ID.test(value) && saudiIdSum(value) % 10 === 0;
}

/** "national_id" for citizens, "iqama" for residents, null if invalid. */
export function saudiIdKind(value: string): "national_id" | "iqama" | null {
  value = foldArabicDigits(value);
  if (!isValidSaudiId(value)) return null;
  return value[0] === "1" ? "national_id" : "iqama";
}

function ibanMod97(iban: string): number {
  const cps = codePoints(iban);
  const rearranged = [...cps.slice(4), ...cps.slice(0, 4)];
  let remainder = 0;
  for (const char of rearranged) {
    for (const d of String(base36Value(char))) {
      remainder = (remainder * 10 + Number(d)) % 97;
    }
  }
  return remainder;
}

function twoDigits(n: number): string {
  return String(n).padStart(2, "0");
}

/** The two ISO 13616 check digits for a 20-character Saudi BBAN. Throws on bad input. */
export function saIbanCheckDigits(bban: string): string {
  bban = foldArabicDigits(bban);
  const upper = bban.toUpperCase();
  if (!/^[0-9A-Z]{20}$/.test(upper)) {
    throw new RangeError("expected a 20-character alphanumeric BBAN");
  }
  return twoDigits(98 - ibanMod97(`SA00${upper}`));
}

/** True for SA + 22 characters passing the ISO 13616 mod-97 check (spaces allowed). */
export function isValidSaIban(value: string): boolean {
  value = foldArabicDigits(value);
  const compact = value.replaceAll(" ", "").toUpperCase();
  return SA_IBAN.test(compact) && ibanMod97(compact) === 1;
}

/** A Saudi mobile number in +9665XXXXXXXX form, or null if it is not one. */
export function normalizeSaMobile(value: string): string | null {
  value = foldArabicDigits(value);
  const compact = value.replace(SPACES_AND_DASHES, "");
  const match = SA_MOBILE.exec(compact);
  return match ? `+966${match[1]}` : null;
}

// --- IBAN (all countries) -----------------------------------------------------------------

/** ISO 13616 IBAN lengths per country, from the SWIFT IBAN registry. */
export const IBAN_LENGTHS: Readonly<Record<string, number>> = Object.freeze({
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22,
  BI: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DJ: 27,
  DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27,
  GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HN: 28, HR: 21, HU: 28,
  IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28,
  LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22,
  MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18, NO: 15, OM: 23,
  PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24,
  SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28,
  TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20, YE: 30,
});
const IBAN_LENGTH = lookupTable(IBAN_LENGTHS);
const IBAN_SHAPE = full(`[A-Z]{2}${D}{2}[0-9A-Z]+`);

/** The two ISO 13616 check digits for a country code and BBAN. Throws on invalid characters. */
export function ibanCheckDigits(country: string, bban: string): string {
  country = foldArabicDigits(country);
  bban = foldArabicDigits(bban);
  return twoDigits(98 - ibanMod97(`${country.toUpperCase()}00${bban.toUpperCase()}`));
}

/** Country code of a valid IBAN (registry length and mod-97), else null. Spaces allowed. */
export function ibanCountry(value: string): string | null {
  value = foldArabicDigits(value);
  const compact = value.replaceAll(" ", "").toUpperCase();
  if (!IBAN_SHAPE.test(compact)) return null;
  const country = compact.slice(0, 2);
  if (IBAN_LENGTH.get(country) !== codePoints(compact).length || ibanMod97(compact) !== 1) {
    return null;
  }
  return country;
}

// --- India: Aadhaar (Verhoeff) --------------------------------------------------------------

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
] as const;
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
] as const;
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9] as const;

function verhoeff(value: string, offset: number): number {
  let check = 0;
  digits(value).reverse().forEach((digit, index) => {
    const p = (VERHOEFF_P[(index + offset) % 8] as readonly number[])[digit] as number;
    check = (VERHOEFF_D[check] as readonly number[])[p] as number;
  });
  return check;
}

/** Verhoeff check digit for a digit string (throws on a non-digit). */
export function verhoeffCheckDigit(value: string): number {
  value = foldArabicDigits(value);
  return VERHOEFF_INV[verhoeff(value, 1)] as number;
}

const AADHAAR = full(`[2-9]${D}{11}`);

/** 12 digits, not starting with 0 or 1, valid Verhoeff check digit. Spaces and dashes allowed. */
export function isValidAadhaar(value: string): boolean {
  value = foldArabicDigits(value);
  const compact = value.replace(SPACES_AND_DASHES, "");
  return AADHAAR.test(compact) && verhoeff(compact, 0) === 0;
}

// --- UK: National Insurance number (format rules) -------------------------------------------

const NINO = full(`(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]${D}{6}[A-D]`);

/**
 * UK National Insurance number format: two prefix letters (D, F, I, Q, U, V never first;
 * D, F, I, O, Q, U, V never second; BG, GB, KN, NK, NT, TN, ZZ never allocated), six
 * digits, suffix A-D.
 */
export function isValidNino(value: string): boolean {
  value = foldArabicDigits(value);
  return NINO.test(value.replace(SPACES, "").toUpperCase());
}

// --- US: Social Security number (format rules) ----------------------------------------------

const SSN = full(`${D}{3}([- ]?)${D}{2}\\1${D}{4}`);

/** AAA-GG-SSSS: area not 000, 666 or 900-999; group not 00; serial not 0000. */
export function isValidSsn(value: string): boolean {
  value = foldArabicDigits(value);
  if (!SSN.test(pyStrip(value))) return false;
  const compact = codePoints(value.replace(SPACES_AND_DASHES, ""));
  const area = compact.slice(0, 3).join("");
  const group = compact.slice(3, 5).join("");
  const serial = compact.slice(5).join("");
  return area !== "000" && area !== "666" && compact[0] !== "9" && group !== "00"
    && serial !== "0000";
}

// --- UAE: Emirates ID (784-YYYY-NNNNNNN-C, Luhn) --------------------------------------------

/** Luhn check digit for a digit string (throws on a non-digit). */
export function luhnCheckDigit(value: string): number {
  value = foldArabicDigits(value);
  let total = 0;
  digits(value).reverse().forEach((digit, index) => {
    const d = digit * (index % 2 === 0 ? 2 : 1);
    total += Math.floor(d / 10) + (d % 10);
  });
  return (10 - (total % 10)) % 10;
}

const EMIRATES_ID = full(`784(?:19|20)${D}{10}`);

/** 15 digits starting 784 (optionally 784-YYYY-NNNNNNN-C) with a valid Luhn check digit. */
export function isValidEmiratesId(value: string): boolean {
  value = foldArabicDigits(value);
  const compact = value.replace(SPACES_AND_DASHES, "");
  if (!EMIRATES_ID.test(compact)) return false;
  const cps = codePoints(compact);
  return luhnCheckDigit(cps.slice(0, -1).join("")) === digitValue(cps[cps.length - 1] as string);
}

// --- Saudi Arabia: other Ministry of Interior computer numbers -------------------------------

// SAMA Rulebook Appendix C: the first digit is the number type (1 citizen, 2 resident,
// 3 or 5 visitor / GCC citizen, 6 pilgrim, 7 entity). The check-digit formula is not
// published (the National Information Center provides it on request), so the Luhn-style
// check used for 1/2 numbers is a heuristic here too.
const SA_MOI_NUMBER = full(`[1235-7]${D}{9}`);

/** Kinds of Saudi Ministry of Interior numbers, by first digit. */
export const SA_MOI_KINDS: Readonly<Record<string, string>> = Object.freeze({
  1: "national_id", 2: "iqama", 3: "sa_visitor_id", 5: "sa_visitor_id",
  6: "sa_pilgrim_id", 7: "sa_entity_number",
});
const MOI_KIND = lookupTable(SA_MOI_KINDS);

/** Kind of a 10-digit Ministry of Interior computer number with a valid check digit. */
export function saudiMoiNumberKind(value: string): string | null {
  value = foldArabicDigits(value);
  if (!SA_MOI_NUMBER.test(value) || saudiIdSum(value) % 10 !== 0) return null;
  return MOI_KIND.get(value[0] as string) ?? null;
}

// --- India: Permanent Account Number (format rules) -----------------------------------------

/** Income Tax Department: the 4th character of a PAN is the holder type. */
export const PAN_HOLDER_TYPES: Readonly<Record<string, string>> = Object.freeze({
  A: "association of persons", B: "body of individuals",
  C: "company", F: "firm / LLP", G: "government agency",
  H: "Hindu undivided family", J: "artificial juridical person",
  L: "local authority", P: "individual", T: "trust",
});
const PAN_HOLDER = lookupTable(PAN_HOLDER_TYPES);
const PAN = full(`[A-Z]{3}[ABCFGHJLPT][A-Z](?!0000)${D}{4}[A-Z]`);

/**
 * PAN format AAAAA9999A: 3 letters, holder-type letter, name letter, 0001-9999, letter.
 * The 10th character is a check letter whose algorithm is not published (not checked).
 * Format placeholders (one repeated letter and one repeated digit, e.g. the documented
 * "AAAAA9999A") are rejected.
 */
export function isValidPan(value: string): boolean {
  value = foldArabicDigits(value);
  const v = pyStrip(value).toUpperCase();
  if (!PAN.test(v)) return false;
  const cps = codePoints(v);
  const letters = [...cps.slice(0, 5), cps[9] as string];
  const numbers = cps.slice(5, 9);
  return !(new Set(letters).size === 1 && new Set(numbers).size === 1);
}

/** PAN holder type (e.g. "individual", "company") of a valid PAN, else null. */
export function panHolderType(value: string): string | null {
  value = foldArabicDigits(value);
  if (!isValidPan(value)) return null;
  return PAN_HOLDER.get(codePoints(pyStrip(value).toUpperCase()).slice(3, 4).join("")) ?? null;
}
