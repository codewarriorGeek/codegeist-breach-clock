import { describe, expect, it } from "vitest";
import {
  addMonths, addUsBusinessDays, isUsBusinessDay, loadRegimes, profileClocks, regimeById,
  regimeClocks, regimeStageOf, usFederalHolidays, type RegimeClock,
} from "../src/index.js";

const AWARE = "2026-12-05T03:10:00Z";
const pick = (clocks: RegimeClock[], key: string): RegimeClock => {
  const c = clocks.find((x) => x.pack_id === key);
  if (!c) throw new Error(`no clock ${key}`);
  return c;
};

describe("regime data", () => {
  it("every regime has stages with a source, an article and a rule", () => {
    const regimes = loadRegimes();
    expect(regimes.map((r) => r.id)).toEqual(
      ["eu-dora", "eu-nis2", "us-sec-8k", "us-hipaa", "us-hipaa-ba", "in-cert-in", "us-ny-dfs"]);
    for (const r of regimes) {
      expect(r.stages.length).toBeGreaterThan(0);
      for (const s of r.stages) {
        expect(s.verified).toBe(true);
        expect(s.source).toMatch(/^https:\/\//);
        expect(s.article.length).toBeGreaterThan(3);
        expect(s.rule.length).toBeGreaterThan(20);
        expect(`${r.id}-${s.key}`).toMatch(/^[a-z0-9-]+$/);
        if (s.from.startsWith("stage:")) expect(r.stages.map((x) => x.key)).toContain(s.from.slice(6));
        if (s.from === "determination") expect(r.determination_term).toBeTruthy();
      }
    }
  });
  it("clock keys are unique and map back to their stage", () => {
    const keys = loadRegimes().flatMap((r) => r.stages.map((s) => `${r.id}-${s.key}`));
    expect(new Set(keys).size).toBe(keys.length);
    expect(regimeStageOf("eu-dora-initial")?.stage.label).toBe("initial notification");
    expect(regimeStageOf("eu-gdpr")).toBeNull();
  });
  it("unknown regime throws", () => {
    expect(() => regimeById("xx")).toThrow(RangeError);
  });
});

describe("EU DORA", () => {
  it("no classification recorded: 4 hours from awareness (fail safe)", () => {
    const c = pick(regimeClocks("eu-dora", { awareAt: AWARE }), "eu-dora-initial");
    expect(c.deadline_utc).toBe("2026-12-05T07:10:00Z");
    expect(c.assumed).toBe("determination");
    expect(c.note).toMatch(/fail safe/);
  });
  it("classified 17 hours later: 4 hours after classification, inside the 24-hour cap", () => {
    const c = pick(regimeClocks("eu-dora", { awareAt: AWARE, determinedAt: { "eu-dora": "2026-12-05T20:00:00Z" } }), "eu-dora-initial");
    expect(c.deadline_utc).toBe("2026-12-06T00:00:00Z");
    expect(c.assumed).toBeNull();
  });
  it("classified 22 hours later: capped at 24 hours after awareness", () => {
    const c = pick(regimeClocks("eu-dora", { awareAt: AWARE, determinedAt: { "eu-dora": "2026-12-06T01:00:00Z" } }), "eu-dora-initial");
    expect(c.deadline_utc).toBe("2026-12-06T03:10:00Z");
  });
  it("classified more than 24 hours after awareness: 4 hours from classification (RTS Art. 5(2))", () => {
    const c = pick(regimeClocks("eu-dora", { awareAt: AWARE, determinedAt: { "eu-dora": "2026-12-06T09:10:00Z" } }), "eu-dora-initial");
    expect(c.deadline_utc).toBe("2026-12-06T13:10:00Z");
  });
  it("notice to clients has no fixed deadline", () => {
    const c = pick(regimeClocks("eu-dora", { awareAt: AWARE }), "eu-dora-clients");
    expect([c.deadline_utc, c.audience, c.article]).toEqual([null, "individuals", "DORA Art. 19(3)"]);
  });
  it("intermediate 72 hours after the initial filing, final one month after the intermediate", () => {
    const clocks = regimeClocks("eu-dora", { awareAt: AWARE,
      filedAt: { "eu-dora-initial": "2026-12-05T06:00:00Z", "eu-dora-intermediate": "2026-12-08T05:00:00Z" } });
    expect(pick(clocks, "eu-dora-intermediate").deadline_utc).toBe("2026-12-08T06:00:00Z");
    expect(pick(clocks, "eu-dora-intermediate").assumed).toBeNull();
    expect(pick(clocks, "eu-dora-final").deadline_utc).toBe("2027-01-08T05:00:00Z");
  });
  it("before filing, later stages count from the previous deadline and say so", () => {
    const clocks = regimeClocks("eu-dora", { awareAt: AWARE });
    expect(pick(clocks, "eu-dora-intermediate").deadline_utc).toBe("2026-12-08T07:10:00Z");
    expect(pick(clocks, "eu-dora-intermediate").assumed).toBe("previous-stage");
    expect(pick(clocks, "eu-dora-final").deadline_utc).toBe("2027-01-08T07:10:00Z");
  });
});

describe("EU NIS2", () => {
  const clocks = regimeClocks("eu-nis2", { awareAt: AWARE }, { timeZone: "Europe/Berlin" });
  it("early warning 24 h, notification 72 h from awareness", () => {
    expect(pick(clocks, "eu-nis2-early-warning").deadline_utc).toBe("2026-12-06T03:10:00Z");
    expect(pick(clocks, "eu-nis2-early-warning").deadline_local?.label).toBe("06 December 2026, 04:10 Europe/Berlin (UTC+1)");
    expect(pick(clocks, "eu-nis2-notification").deadline_utc).toBe("2026-12-08T03:10:00Z");
  });
  it("final report one month after the notification", () => {
    expect(pick(clocks, "eu-nis2-final").deadline_utc).toBe("2027-01-08T03:10:00Z");
    const filed = regimeClocks("eu-nis2", { awareAt: AWARE, filedAt: { "eu-nis2-notification": "2026-12-07T10:00:00Z" } });
    expect(pick(filed, "eu-nis2-final").deadline_utc).toBe("2027-01-07T10:00:00Z");
  });
  it("notice to service recipients has no fixed deadline", () => {
    const c = pick(clocks, "eu-nis2-recipients");
    expect(c.deadline_utc).toBeNull();
    expect(c.deadline_label).toBe("no fixed period");
    expect(c.audience).toBe("individuals");
  });
});

describe("months", () => {
  it("same date next month, clamped to the month's end", () => {
    expect(addMonths(new Date("2027-01-31T09:00:00Z"), 1).toISOString()).toBe("2027-02-28T09:00:00.000Z");
    expect(addMonths(new Date("2028-01-31T09:00:00Z"), 1).toISOString()).toBe("2028-02-29T09:00:00.000Z");
    expect(addMonths(new Date("2026-12-15T09:00:00Z"), 1).toISOString()).toBe("2027-01-15T09:00:00.000Z");
  });
});

describe("US federal holidays and business days", () => {
  it("2026 holidays as observed", () => {
    expect([...usFederalHolidays(2026)].sort()).toEqual([
      "2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03",
      "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25"]);
  });
  it("2027: Christmas and the next New Year's Day fall on Saturdays", () => {
    const h = usFederalHolidays(2027);
    expect(h.has("2027-12-24")).toBe(true);
    expect(h.has("2027-12-31")).toBe(true);
    expect(usFederalHolidays(2028).has("2027-12-31")).toBe(false);
    expect(h.has("2027-06-18")).toBe(true);   // Juneteenth on a Saturday, observed Friday
  });
  it("weekends and holidays are not business days", () => {
    expect(isUsBusinessDay("2026-12-25")).toBe(false);
    expect(isUsBusinessDay("2026-12-26")).toBe(false);
    expect(isUsBusinessDay("2026-12-28")).toBe(true);
  });
  it("counts from the event's New York date, ends at the cutoff", () => {
    // Thursday 17 Dec 2026, 10:00 New York: Fri 18, Mon 21, Tue 22, Wed 23.
    expect(addUsBusinessDays(new Date("2026-12-17T15:00:00Z"), 4, "America/New_York", "17:30").toISOString())
      .toBe("2026-12-23T22:30:00.000Z");
    // Monday 21 Dec: Tue 22, Wed 23, Thu 24, (Fri 25 Christmas) Mon 28.
    expect(addUsBusinessDays(new Date("2026-12-21T15:00:00Z"), 4, "America/New_York", "17:30").toISOString())
      .toBe("2026-12-28T22:30:00.000Z");
    // 02:00 UTC Saturday is still Friday evening in New York: Mon, Tue, Wed, Thu.
    expect(addUsBusinessDays(new Date("2026-12-12T02:00:00Z"), 4, "America/New_York", "17:30").toISOString())
      .toBe("2026-12-17T22:30:00.000Z");
    // Summer time: 17:30 EDT is 21:30 UTC. Wed 1 Jul 2026: Thu 2, (Fri 3 observed July 4), Mon 6, Tue 7, Wed 8.
    expect(addUsBusinessDays(new Date("2026-07-01T14:00:00Z"), 4, "America/New_York", "17:30").toISOString())
      .toBe("2026-07-08T21:30:00.000Z");
  });
});

describe("SEC 8-K Item 1.05", () => {
  it("four business days after the materiality determination", () => {
    const c = pick(regimeClocks("us-sec-8k", { awareAt: "2026-12-10T12:00:00Z",
      determinedAt: { "us-sec-8k": "2026-12-21T15:00:00Z" } }), "us-sec-8k-filing");
    expect(c.deadline_utc).toBe("2026-12-28T22:30:00Z");
    expect(c.hours).toBeNull();
    expect(c.note).toMatch(/federal holidays/);
  });
  it("no determination recorded: counted from awareness and flagged", () => {
    const c = pick(regimeClocks("us-sec-8k", { awareAt: "2026-12-17T15:00:00Z" }), "us-sec-8k-filing");
    expect(c.deadline_utc).toBe("2026-12-23T22:30:00Z");
    expect(c.assumed).toBe("determination");
  });
});

describe("US HIPAA", () => {
  const aware = "2026-10-20T14:00:00Z";
  it("fewer than 500 people: individuals in 60 days, HHS by 1 March of the next year", () => {
    const clocks = regimeClocks("us-hipaa", { awareAt: aware, affected: 300, personalData: true }, { timeZone: "America/New_York" });
    expect(clocks.map((c) => c.stage)).toEqual(["individuals", "hhs-log"]);
    expect(pick(clocks, "us-hipaa-individuals").deadline_utc).toBe("2026-12-19T14:00:00Z");
    expect(pick(clocks, "us-hipaa-hhs-log").deadline_local?.iso).toBe("2027-03-01T23:59:00-05:00");
  });
  it("leap year: the annual log is due 29 February", () => {
    const clocks = regimeClocks("us-hipaa", { awareAt: "2027-06-01T12:00:00Z", affected: 10 }, { timeZone: "America/New_York" });
    expect(pick(clocks, "us-hipaa-hhs-log").deadline_local?.iso).toBe("2028-02-29T23:59:00-05:00");
  });
  it("500 or more: HHS with the individuals; media when more than 500", () => {
    const clocks = regimeClocks("us-hipaa", { awareAt: aware, affected: 1200 });
    expect(clocks.map((c) => c.stage)).toEqual(["individuals", "hhs", "media"]);
    expect(pick(clocks, "us-hipaa-hhs").deadline_utc).toBe("2026-12-19T14:00:00Z");
    expect(pick(clocks, "us-hipaa-hhs").assumed).toBeNull();
    const exactly500 = regimeClocks("us-hipaa", { awareAt: aware, affected: 500 });
    expect(exactly500.map((c) => c.stage)).toEqual(["individuals", "hhs"]);
  });
  it("count unknown: the earlier duties are assumed (fail safe)", () => {
    const clocks = regimeClocks("us-hipaa", { awareAt: aware, affected: null });
    expect(clocks.map((c) => c.stage)).toEqual(["individuals", "hhs", "media"]);
    expect(pick(clocks, "us-hipaa-hhs").assumed).toBe("affected");
  });
  it("no personal data: no HIPAA clocks", () => {
    expect(regimeClocks("us-hipaa", { awareAt: aware, personalData: false })).toEqual([]);
    expect(regimeClocks("us-hipaa-ba", { awareAt: aware, personalData: false })).toEqual([]);
  });
  it("business associate: 60 days to the covered entity", () => {
    const c = pick(regimeClocks("us-hipaa-ba", { awareAt: aware }), "us-hipaa-ba-covered-entity");
    expect(c.deadline_utc).toBe("2026-12-19T14:00:00Z");
  });
});

describe("India CERT-In and NYDFS", () => {
  it("CERT-In: 6 hours from noticing, with or without personal data", () => {
    const c = pick(regimeClocks("in-cert-in", { awareAt: AWARE, personalData: false }, { timeZone: "Asia/Kolkata" }), "in-cert-in-report");
    expect(c.deadline_utc).toBe("2026-12-05T09:10:00Z");
    expect(c.deadline_local?.label).toBe("05 December 2026, 14:40 Asia/Kolkata (UTC+5:30)");
  });
  it("NYDFS: 72 hours from the determination", () => {
    const c = pick(regimeClocks("us-ny-dfs", { awareAt: AWARE, determinedAt: { "us-ny-dfs": "2026-12-06T00:00:00Z" } }), "us-ny-dfs-notice");
    expect(c.deadline_utc).toBe("2026-12-09T00:00:00Z");
  });
});

describe("profile", () => {
  it("clocks for every regime in the profile, Hijri date included", () => {
    const clocks = profileClocks(["eu-dora", "in-cert-in"], { awareAt: AWARE });
    expect(clocks.map((c) => c.pack_id)).toEqual(["eu-dora-initial", "eu-dora-intermediate", "eu-dora-final", "eu-dora-clients", "in-cert-in-report"]);
    expect(clocks[0]?.deadline_umm_al_qura?.iso).toMatch(/^1448-/);
  });
});
