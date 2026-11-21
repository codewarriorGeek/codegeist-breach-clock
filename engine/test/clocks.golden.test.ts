import { describe, expect, it } from "vitest";
import clockFixtures from "../fixtures/clocks.json" with { type: "json" };
import hijriFixtures from "../fixtures/hijri.json" with { type: "json" };
import {
  HIJRI_MONTHS_AR, HIJRI_MONTHS_EN, UMM_AL_QURA_CROSS_CHECKED, breachClocks, packById,
  ummAlQuraFromGregorian,
} from "../src/index.js";
import { plain, type Fixture } from "./golden.js";

const cases = clockFixtures.cases as Fixture[];
const EXTRA = ["pack_id", "law", "condition", "source", "deadline_local", "deadline_umm_al_qura"];

describe("breach clocks (golden, from scripts/log_sampler.py clocks())", () => {
  it("fixtures include the Hijri labels", () => expect(clockFixtures.hijri).toBe(true));
  it.each(cases.map((c, i) => [i, c] as const))("clocks #%i", (_i, c) => {
    const [id, when, today] = c.args as [string, string, string];
    const ts = plain(breachClocks(packById(id), when, { today })) as Record<string, unknown>[];
    const py = c.out as Record<string, unknown>[];
    expect(ts.length).toBe(py.length);
    ts.forEach((clock, k) => {
      const subset = Object.fromEntries(Object.entries(clock).filter(([key]) => !EXTRA.includes(key)));
      expect(subset).toStrictEqual(py[k]);
    });
  });
});

describe("Umm al-Qura (golden, from hijridate)", () => {
  it("month names match hijridate", () => {
    expect([...HIJRI_MONTHS_EN]).toStrictEqual(hijriFixtures.month_names.en);
    expect([...HIJRI_MONTHS_AR]).toStrictEqual(hijriFixtures.month_names.ar);
  });
  const { from, to } = UMM_AL_QURA_CROSS_CHECKED;
  const days = hijriFixtures.days as [string, string][];
  const inRange = days.filter(([g]) => g >= from && g <= to);

  it(`Intl islamic-umalqura matches hijridate on every day ${from}..${to} (${inRange.length} days)`, () => {
    expect(inRange.length).toBe(10985);   // every day of 1420-1450 AH
    const mismatches: string[] = [];
    for (const [greg, hijri] of inRange) {
      const got = ummAlQuraFromGregorian(greg);
      if (got.iso !== hijri) mismatches.push(`${greg}: python ${hijri}, ts ${got.iso}`);
      expect(got.cross_checked).toBe(true);
    }
    expect(mismatches).toStrictEqual([]);
  });

  it("outside the cross-checked range the tables may differ by one day (known difference)", () => {
    const outside = days.filter(([g]) => g < from || g > to);
    let differ = 0;
    for (const [greg, hijri] of outside) {
      const got = ummAlQuraFromGregorian(greg);
      expect(got.cross_checked).toBe(false);
      if (got.iso !== hijri) {
        differ += 1;
        const [gy, gm, gd] = got.iso.split("-").map(Number) as [number, number, number];
        const [py, pm, pd] = hijri.split("-").map(Number) as [number, number, number];
        // never more than one day apart: same month and adjacent day, or a month boundary
        const sameMonth = gy === py && gm === pm && Math.abs(gd - pd) <= 2;
        const boundary = (gd >= 29 && pd <= 2) || (pd >= 29 && gd <= 2);
        expect(sameMonth || boundary, `${greg}: python ${hijri}, ts ${got.iso}`).toBe(true);
      }
    }
    expect(differ).toBeGreaterThan(0);
  });
});
