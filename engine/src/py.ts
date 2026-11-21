/**
 * Small helpers that reproduce Python string and dict semantics exactly, so the port
 * behaves like the Amanah Python engine on every input (including non-ASCII text).
 * Internal module: not part of the public API.
 */

/** Characters for which Python's `str.isspace()` (and the `\s` regex class) is true. */
export const PY_SPACE =
  "\\t\\n\\v\\f\\r\\u001c-\\u001f \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";

/** Python `\d` in a str pattern: any Unicode decimal digit (category Nd). */
export const PY_DIGIT = "\\p{Nd}";

/** Python `\w` in a str pattern: Unicode letters, numbers and the underscore. */
export const PY_WORD = "[\\p{L}\\p{N}_]";

const SPACE_CLASS = new RegExp(`[${PY_SPACE}]`, "u");
const LEADING_SPACE = new RegExp(`^[${PY_SPACE}]+`, "u");
const TRAILING_SPACE = new RegExp(`[${PY_SPACE}]+$`, "u");
const ND = /^\p{Nd}$/u;

/** Python `str.strip()` with no arguments. */
export function pyStrip(value: string): string {
  return value.replace(LEADING_SPACE, "").replace(TRAILING_SPACE, "");
}

/** Python `str.isspace()` for one character. */
export function isPySpace(char: string): boolean {
  return SPACE_CLASS.test(char);
}

/** Split a string into Unicode code points (Python indexes strings by code point). */
export function codePoints(value: string): string[] {
  return Array.from(value);
}

/** Python `len(str)`. */
export function pyLen(value: string): number {
  return codePoints(value).length;
}

/** True for a single Unicode decimal digit (what Python's `int(char)` accepts). */
export function isDecimal(char: string): boolean {
  return ND.test(char);
}

/**
 * Value of a Unicode decimal digit, as Python's `int(char)`. Unicode guarantees that
 * every Nd digit belongs to a contiguous run of complete 0..9 sets, so the value is the
 * distance from the start of its run, modulo 10. Throws for anything else.
 */
export function digitValue(char: string): number {
  if (!isDecimal(char)) {
    throw new RangeError(`invalid literal for int(): ${JSON.stringify(char)}`);
  }
  const cp = char.codePointAt(0) as number;
  let start = cp;
  while (start > 0 && ND.test(String.fromCodePoint(start - 1))) start -= 1;
  return (cp - start) % 10;
}

/** Python `int(char, 36)` for a single character. */
export function base36Value(char: string): number {
  if (isDecimal(char)) return digitValue(char);
  const code = char.charCodeAt(0);
  if (char.length === 1 && code >= 65 && code <= 90) return code - 55;
  if (char.length === 1 && code >= 97 && code <= 122) return code - 87;
  throw new RangeError(`invalid literal for int() with base 36: ${JSON.stringify(char)}`);
}

/** Compare strings by code point, like Python's `sorted()` on str. */
export function pyCompare(a: string, b: string): number {
  const ca = codePoints(a);
  const cb = codePoints(b);
  const n = Math.min(ca.length, cb.length);
  for (let i = 0; i < n; i += 1) {
    const x = (ca[i] as string).codePointAt(0) as number;
    const y = (cb[i] as string).codePointAt(0) as number;
    if (x !== y) return x - y;
  }
  return ca.length - cb.length;
}

/** Python `sorted(iterable_of_str)`. */
export function pySorted(values: Iterable<string>): string[] {
  return Array.from(values).sort(pyCompare);
}

/** Python `dict.get(key, default)` on a plain JSON object (own keys only). */
export function pyGet<T>(obj: object | null | undefined, key: string, fallback: T): unknown | T {
  if (obj && Object.prototype.hasOwnProperty.call(obj, key)) {
    return (obj as Record<string, unknown>)[key];
  }
  return fallback;
}

/** Python truthiness for JSON values. */
export function truthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false || value === 0 || value === "") {
    return false;
  }
  if (Array.isArray(value)) return value.length > 0;
  if (value instanceof Set || value instanceof Map) return value.size > 0;
  if (typeof value === "number") return !Number.isNaN(value);
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

/** Python `str(value)` for JSON values, as used inside f-strings. */
export function pyStr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  return String(value);
}

/** A lookup table with own-key semantics (never falls through to Object.prototype). */
export function lookupTable<V>(table: Record<string, V>): ReadonlyMap<string, V> {
  return new Map(Object.entries(table));
}
