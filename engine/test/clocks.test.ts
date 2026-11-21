import { describe, expect, it } from "vitest";
import hijriFixtures from "../fixtures/hijri.json" with { type: "json" };
import {
  PER_PACK, breachClocks, clockState, clocksForResolution, computeBreachClocks, earliestClock,
  localDateTime, packById, parseInstant, regionCountry, resolve, ummAlQura, type BreachClock,
} from "../src/index.js";

// Ground truth for Hijri dates: the Python hijridate library (fixtures/hijri.json).
const HIJRI = new Map(hijriFixtures.days as [string, string][]);
const hijriOf = (gregorian: string): string => {
  const h = HIJRI.get(gregorian);
  if (!h) throw new Error(`no hijridate fixture for ${gregorian}`);
  return h;
};

const TODAY = "2026-11-06";
const clock = (clocks: BreachClock[], packId: string, audience: string): BreachClock => {
  const c = clocks.find((x) => x.pack_id === packId && x.audience === audience);
  if (!c) throw new Error(`no ${audience} clock for ${packId}`);
  return c;
};

describe("72-hour regulator clocks", () => {
  const clocks = computeBreachClocks({
    discoveredAt: "2026-12-05T03:10:00Z", packs: ["sa-pdpl", "eu-gdpr", "uk-gdpr", "in-dpdp"],
    timeZone: "Asia/Riyadh", today: TODAY,
  });

  it.each(["sa-pdpl", "eu-gdpr", "uk-gdpr", "in-dpdp"])("%s regulator: 72 h from awareness", (id) => {
    const c = clock(clocks, id, "regulator");
    expect(c.hours).toBe(72);
    expect(c.deadline_utc).toBe("2026-12-08T03:10:00Z");
    expect(c.deadline_local?.iso).toBe("2026-12-08T06:10:00+03:00");
    expect(c.deadline_local?.label).toBe("08 December 2026, 06:10 Asia/Riyadh (UTC+3)");
    expect(c.rule).toBe(packById(id).breach_notification?.regulator?.deadline);
    expect(c.article).toBe(packById(id).breach_notification?.regulator?.article);
    expect(c.verified).toBe(true);
    expect(c.deadline_label).toBeUndefined();
  });

  it("individual notices without fixed hours have no computed deadline", () => {
    for (const id of ["sa-pdpl", "eu-gdpr", "uk-gdpr", "in-dpdp"]) {
      const c = clock(clocks, id, "individuals");
      expect(c.hours).toBeNull();
      expect(c.deadline_utc).toBeNull();
      expect(c.deadline_local).toBeNull();
      expect(c.deadline_umm_al_qura).toBeNull();
      expect(c.deadline_label).toBe(PER_PACK);
    }
  });

  it("Saudi PDPL keeps the Python Riyadh and Hijri labels", () => {
    const c = clock(clocks, "sa-pdpl", "regulator");
    expect(c.deadline_gregorian).toBe("08 December 2026, 06:10 Asia/Riyadh (UTC+3)");
    expect(hijriOf("2026-12-08")).toBe("1448-06-28");
    expect(c.deadline_hijri).toBe(
      "1448-06-28 (28 Jumada al-Akhirah 1448 AH / 28 جمادى الآخرة 1448 هـ)");
    expect(c.deadline_umm_al_qura).toMatchObject({
      iso: "1448-06-28", year: 1448, month: 6, day: 28, month_name: "Jumada al-Akhirah",
      month_name_ar: "جمادى الآخرة", time_zone: "Asia/Riyadh", gregorian: "2026-12-08",
      cross_checked: true,
    });
    expect(clock(clocks, "eu-gdpr", "regulator").deadline_hijri).toBeUndefined();
  });

  it("India DPDP clocks carry the not-yet-in-force note before full commencement", () => {
    expect(clock(clocks, "in-dpdp", "regulator").note).toContain(
      "India DPDP is not yet fully in force (full commencement 2027-05-13).");
    const later = breachClocks(packById("in-dpdp"), "2027-06-01T00:00:00Z", { today: "2027-05-14" });
    expect(later[0]?.note).not.toContain("not yet fully in force");
  });
});

describe("California: 720-hour individual notice", () => {
  const clocks = breachClocks(packById("us-ca-ccpa"), "2026-11-06T03:10:00Z",
    { timeZone: "America/Los_Angeles", today: TODAY });

  it("individuals: 30 calendar days = 720 h", () => {
    const c = clock(clocks, "us-ca-ccpa", "individuals");
    expect(c.hours).toBe(720);
    expect(c.deadline_utc).toBe("2026-12-06T03:10:00Z");
    // PDT (-07:00) at discovery, PST (-08:00) at the deadline: elapsed hours are exact.
    expect(c.deadline_local?.iso).toBe("2026-12-05T19:10:00-08:00");
    expect(c.article).toBe("Cal. Civ. Code §1798.82(a)(2)(A)");
  });

  it("Attorney General sample notice has no fixed hours from discovery", () => {
    const c = clock(clocks, "us-ca-ccpa", "regulator");
    expect(c.hours).toBeNull();
    expect(c.deadline_utc).toBeNull();
    expect(c.deadline_label).toBe(PER_PACK);
    expect(c.rule).toContain("within 15 calendar days of notifying affected consumers");
  });
});

describe("UAE PDPL: no fixed hours in the Decree-Law", () => {
  it("both clocks are open-ended and quote the pack", () => {
    const clocks = breachClocks(packById("ae-pdpl"), "2026-11-06T03:10:00Z", { today: TODAY });
    expect(clocks.map((c) => c.audience)).toStrictEqual(["regulator", "individuals"]);
    for (const c of clocks) {
      expect(c.hours).toBeNull();
      expect(c.deadline_utc).toBeNull();
      expect(c.deadline_label).toBe(PER_PACK);
      expect(clockState(c, "2030-01-01T00:00:00Z")).toStrictEqual(
        { state: "no-fixed-deadline", remaining_ms: null });
    }
    expect(clocks[0]?.rule).toContain("no fixed number of hours in the Decree-Law");
    expect(earliestClock(clocks)).toBeNull();
  });
});

describe("time zones and daylight saving time", () => {
  const regulator = (when: string, timeZone: string): BreachClock =>
    clock(breachClocks(packById("eu-gdpr"), when, { timeZone, today: TODAY }), "eu-gdpr", "regulator");

  it("US spring forward: the wall clock moves an hour, the elapsed time does not", () => {
    const c = regulator("2026-03-06T12:00:00Z", "America/Los_Angeles");   // 04:00 PST
    expect(localDateTime(parseInstant("2026-03-06T12:00:00Z"), "America/Los_Angeles").iso)
      .toBe("2026-03-06T04:00:00-08:00");
    expect(c.deadline_utc).toBe("2026-03-09T12:00:00Z");
    expect(c.deadline_local?.iso).toBe("2026-03-09T05:00:00-07:00");
    expect(c.deadline_local?.label).toBe("09 March 2026, 05:00 America/Los_Angeles (UTC-7)");
  });

  it("EU autumn fall back (Europe/London and Europe/Berlin)", () => {
    const london = regulator("2026-10-23T22:30:00Z", "Europe/London");   // 23:30 BST
    expect(london.deadline_utc).toBe("2026-10-26T22:30:00Z");
    expect(london.deadline_local?.iso).toBe("2026-10-26T22:30:00+00:00");
    expect(london.deadline_local?.label).toBe("26 October 2026, 22:30 Europe/London (UTC+0)");
    const berlin = regulator("2026-10-23T22:30:00Z", "Europe/Berlin");
    expect(berlin.deadline_local?.iso).toBe("2026-10-26T23:30:00+01:00");
  });

  it("deadline inside the skipped spring-forward hour of the discovery zone", () => {
    // 2026-03-29 01:30 UTC is 02:30 in a zone that jumps 02:00 -> 03:00 CET -> CEST at 01:00 UTC.
    const c = regulator("2026-03-26T01:30:00Z", "Europe/Berlin");
    expect(c.deadline_utc).toBe("2026-03-29T01:30:00Z");
    expect(c.deadline_local?.iso).toBe("2026-03-29T03:30:00+02:00");
  });

  it("half-hour and quarter-hour offsets", () => {
    expect(regulator("2026-11-06T03:10:00Z", "Asia/Kolkata").deadline_local?.iso)
      .toBe("2026-11-09T08:40:00+05:30");
    expect(regulator("2026-11-06T03:10:00Z", "Asia/Kolkata").deadline_local?.label)
      .toBe("09 November 2026, 08:40 Asia/Kolkata (UTC+5:30)");
    expect(regulator("2026-11-06T03:10:00Z", "Asia/Kathmandu").deadline_local?.utc_offset)
      .toBe("+05:45");
    expect(regulator("2026-12-01T00:00:00Z", "Pacific/Chatham").deadline_local?.iso)
      .toBe("2026-12-04T13:45:00+13:45");
    expect(regulator("2026-11-06T03:10:00Z", "America/St_Johns").deadline_local?.iso)
      .toBe("2026-11-08T23:40:00-03:30");
  });

  it("default local zone is UTC; offsets in the discovery time are honoured", () => {
    const a = breachClocks(packById("sa-pdpl"), "2026-11-06T06:10:00+03:00", { today: TODAY });
    const b = breachClocks(packById("sa-pdpl"), "2026-11-06T03:10:00Z", { today: TODAY });
    expect(a).toStrictEqual(b);
    expect(a[0]?.deadline_local?.iso).toBe("2026-11-09T03:10:00+00:00");
    expect(a[0]?.deadline_local?.time_zone).toBe("UTC");
    expect(breachClocks(packById("sa-pdpl"), "2026-11-05T21:10:00-06:00", { today: TODAY })[0]
      ?.deadline_utc).toBe("2026-11-09T03:10:00Z");
  });

  it("leap day, year end and fractional seconds", () => {
    expect(regulator("2028-02-27T12:00:00Z", "UTC").deadline_utc).toBe("2028-03-01T12:00:00Z");
    expect(regulator("2027-02-26T12:00:00Z", "UTC").deadline_utc).toBe("2027-03-01T12:00:00Z");
    expect(regulator("2026-12-31T23:59:59Z", "UTC").deadline_utc).toBe("2027-01-03T23:59:59Z");
    expect(regulator("2026-11-06T03:10:00.987654Z", "UTC").deadline_utc)
      .toBe("2026-11-09T03:10:00Z");
  });

  it("rejects ambiguous or invalid input", () => {
    const pack = packById("eu-gdpr");
    expect(() => breachClocks(pack, "2026-11-06T03:10:00")).toThrow(RangeError);
    expect(() => breachClocks(pack, "2026-02-30T03:10:00Z")).toThrow(RangeError);
    expect(() => breachClocks(pack, "06/11/2026 03:10")).toThrow(RangeError);
    expect(() => breachClocks(pack, new Date(Number.NaN))).toThrow(RangeError);
    expect(() => breachClocks(pack, "2026-11-06T03:10:00Z", { timeZone: "Mars/Olympus" }))
      .toThrow(RangeError);
    expect(() => computeBreachClocks({ discoveredAt: "2026-11-06T03:10:00Z", packs: ["xx-law"] }))
      .toThrow(RangeError);
  });
});

describe("Umm al-Qura dates", () => {
  it("uses the calendar day in the Hijri time zone (default Asia/Riyadh)", () => {
    // 22:00 UTC on 7 Dec is already 8 Dec in Riyadh.
    const instant = parseInstant("2026-12-07T22:00:00Z");
    expect(ummAlQura(instant).iso).toBe(hijriOf("2026-12-08"));
    expect(ummAlQura(instant, "UTC").iso).toBe(hijriOf("2026-12-07"));
    const c = breachClocks(packById("eu-gdpr"), "2026-12-04T22:00:00Z",
      { hijriTimeZone: "UTC", today: TODAY })[0];
    expect(c?.deadline_umm_al_qura?.iso).toBe(hijriOf("2026-12-07"));
    expect(c?.deadline_umm_al_qura?.gregorian).toBe("2026-12-07");
  });

  it("formats month names in English and Arabic", () => {
    const d = ummAlQura(parseInstant("2027-02-10T12:00:00Z"));
    expect(d.iso).toBe(hijriOf("2027-02-10"));
    expect(d.label).toBe(`${d.iso} (${d.day} ${d.month_name} ${d.year} AH / ${d.day} `
      + `${d.month_name_ar} ${d.year} هـ)`);
    expect(d.month_name).toBe("Ramadan");
    expect(d.month_name_ar).toBe("رمضان");
  });

  it("flags dates outside the cross-checked range", () => {
    expect(ummAlQura(parseInstant("2029-05-13T12:00:00Z")).cross_checked).toBe(true);
    expect(ummAlQura(parseInstant("2029-05-14T12:00:00Z")).cross_checked).toBe(false);
    expect(ummAlQura(parseInstant("1999-04-16T12:00:00Z")).cross_checked).toBe(false);
  });
});

describe("clock state and resolution", () => {
  const c = { deadline_utc: "2026-11-09T03:10:00Z" };
  it.each([
    ["2026-11-06T03:10:00Z", "running"],
    ["2026-11-08T03:09:59Z", "running"],
    ["2026-11-08T03:10:00Z", "due-24h"],
    ["2026-11-08T21:10:00Z", "due-6h"],
    ["2026-11-09T03:09:59Z", "due-6h"],
    ["2026-11-09T03:10:00Z", "overdue"],
    ["2026-11-10T00:00:00Z", "overdue"],
  ])("at %s the clock is %s", (now, state) => {
    expect(clockState(c, now).state).toBe(state);
  });

  it("remaining time is exact", () => {
    expect(clockState(c, "2026-11-08T03:10:00Z").remaining_ms).toBe(24 * 3_600_000);
    expect(clockState(c, "2026-11-09T04:10:00Z").remaining_ms).toBe(-3_600_000);
  });

  it("strategy scenario: markets SA, AE, DE; controller SA; one system in eu-central-1", () => {
    const section = resolve(
      { markets: ["SA", "AE", "DE"], controller_country: "SA" },
      [{ region: "eu-central-1", country: regionCountry("eu-central-1"),
         evidence: { file: "data-map", line: 0 } }],
      [], { today: TODAY });
    expect(section.applicable_packs.map((p) => p.id)).toStrictEqual(["ae-pdpl", "eu-gdpr", "sa-pdpl"]);
    const clocks = clocksForResolution(section, "2026-12-05T03:10:00Z",
      { timeZone: "Asia/Riyadh", today: TODAY });
    expect(clocks.map((x) => `${x.pack_id}/${x.audience}/${x.hours}`)).toStrictEqual([
      "ae-pdpl/regulator/null", "ae-pdpl/individuals/null",
      "eu-gdpr/regulator/72", "eu-gdpr/individuals/null",
      "sa-pdpl/regulator/72", "sa-pdpl/individuals/null",
    ]);
    expect(earliestClock(clocks)?.pack_id).toBe("eu-gdpr");
    expect(earliestClock(clocks)?.deadline_utc).toBe("2026-12-08T03:10:00Z");
  });
});

describe("Forge fixes over the Python engine", () => {
  const india = packById("in-dpdp");
  const notes = (clocks: BreachClock[]): string => clocks.map((c) => c.note).join(" ");

  it("judges commencement on the discovery date, not on today", () => {
    expect(notes(breachClocks(india, "2026-11-06T03:10:00Z"))).toMatch(/not yet fully in force/);
    expect(notes(breachClocks(india, "2027-06-01T09:00:00Z"))).not.toMatch(/not yet fully in force/);
    // the engine waits for the latest possible commencement date in the pack (14 May 2027)
    expect(notes(breachClocks(india, "2027-05-13T23:59:00Z"))).toMatch(/not yet fully in force/);
    expect(notes(breachClocks(india, "2027-05-14T00:00:00Z"))).not.toMatch(/not yet fully in force/);
  });

  it("still lets the caller override the commencement date", () => {
    expect(notes(breachClocks(india, "2027-06-01T09:00:00Z", { today: "2026-11-06" })))
      .toMatch(/not yet fully in force/);
  });

  it("never lists a local / in-cluster deployment as a cross-border transfer", () => {
    const section = resolve(
      { markets: ["SA"], controller_country: "SA" },
      [{ region: "riyadh", country: "SA", evidence: { file: "infra/main.tf", line: 1 } },
       { region: "local", country: "LOCAL", evidence: { file: "infra/main.tf", line: 1 } },
       { region: "us-east-1", country: regionCountry("us-east-1"), evidence: { file: "infra/main.tf", line: 1 } }],
      [], { today: "2026-11-06" });
    const routes = section.deployment_transfers.map((t) => t.country);
    expect(routes).not.toContain("LOCAL");
    expect(routes).toContain("US");
  });
});
