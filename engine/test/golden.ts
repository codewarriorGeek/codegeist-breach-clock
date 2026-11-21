import { expect, it } from "vitest";

/** A golden fixture produced by fixtures/gen_fixtures.py from the Python engine. */
export interface Fixture {
  fn: string;
  args: unknown[];
  out?: unknown;
  error?: string;
  [key: string]: unknown;
}

/** JSON round trip: drops undefined, turns the result into plain data like Python's json. */
export function plain(value: unknown): unknown {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

/** One vitest case per fixture of `fn`; `run` maps the fixture args to the TS result. */
export function golden(cases: Fixture[], fn: string, run: (...args: any[]) => unknown): void {
  const selected = cases.filter((c) => c.fn === fn);
  if (selected.length === 0) throw new Error(`no fixtures for ${fn}`);
  it.each(selected.map((c, i) => [i, c] as const))(`${fn} #%i`, (_i, c) => {
    if (c.error) {
      expect(() => run(...c.args)).toThrow();
    } else {
      expect(plain(run(...c.args))).toStrictEqual(c.out);
    }
  });
}
