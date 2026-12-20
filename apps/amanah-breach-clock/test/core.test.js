import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, assessIncident, normaliseSettings, zonedToUtc } from "../src/core.js";

// The demo company's privacy settings, without the reporting duties added on 15 Dec (DORA):
// these tests and the controls registered on 9 Dec are about the privacy laws.
const PRIVACY_DEMO = { ...DEMO_SETTINGS, regimes: [] };

const demo = normaliseSettings(PRIVACY_DEMO);

describe("zonedToUtc", () => {
  it("converts Riyadh wall time (UTC+3, no DST)", () => {
    expect(zonedToUtc("2026-12-05", "03:10", "Asia/Riyadh").toISOString())
      .toBe("2026-12-05T00:10:00.000Z");
  });
  it("handles a DST zone on both sides of the change", () => {
    expect(zonedToUtc("2026-07-01", "12:00", "Europe/Berlin").toISOString())
      .toBe("2026-07-01T10:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "12:00", "Europe/Berlin").toISOString())
      .toBe("2026-12-01T11:00:00.000Z");
  });
  it("rejects missing input", () => {
    expect(() => zonedToUtc("", "03:10", "UTC")).toThrow(/awareness/);
  });
});

describe("normaliseSettings", () => {
  it("accepts the demo scenario", () => {
    expect(demo.systems.map((s) => s.id)).toEqual(
      ["support-transcripts", "core-banking", "crm", "analytics"]);
  });
  it("rejects an unknown region, market or time zone", () => {
    expect(() => normaliseSettings({ systems: [{ name: "X", region: "mars-1" }] })).toThrow(/region/);
    expect(() => normaliseSettings({ markets: ["ZZ"] })).toThrow(/market/);
    expect(() => normaliseSettings({ timeZone: "Nowhere/City" })).toThrow(/time zone/);
  });
  it("de-duplicates system ids", () => {
    const s = normaliseSettings({ systems: [{ name: "CRM", region: "me-central-1" },
      { name: "CRM", region: "me-central-1" }] });
    expect(s.systems.map((x) => x.id)).toEqual(["crm", "crm-2"]);
  });
});

describe("assessIncident (demo journey from the strategy)", () => {
  const incident = { personalData: true, systemIds: ["support-transcripts"],
    awareAt: "2026-12-05T00:10:00.000Z" };
  const view = assessIncident(demo, incident, new Date("2026-12-06T00:10:00Z"));

  it("finds Saudi PDPL, EU GDPR and UAE PDPL, and not UK GDPR", () => {
    expect(view.laws.map((l) => l.id).sort()).toEqual(["ae-pdpl", "eu-gdpr", "sa-pdpl"]);
    expect(view.notInScope.map((l) => l.id)).toContain("uk-gdpr");
  });
  it("says settings, not amanah.yml, in the reasons", () => {
    const all = JSON.stringify(view.laws.map((l) => l.why));
    expect(all).not.toMatch(/amanah\.yml|controller_country| -> /);
    const sa = view.laws.find((l) => l.id === "sa-pdpl").why;
    expect(sa).toContainEqual({ cause: "You serve Saudi Arabia (markets in settings)",
      effect: "Data subjects in Saudi Arabia", cite: "Saudi PDPL Art. 2(1)" });
    expect(sa[1].cause).toBe("Your controller is established in Saudi Arabia (settings)");
  });
  it("names the authority to notify in a few words", () => {
    const names = Object.fromEntries(view.laws.map((l) => [l.id, l.regulator]));
    expect(names["sa-pdpl"]).toBe("Saudi Data & AI Authority (SDAIA)");
    expect(names["ae-pdpl"]).toBe("UAE Data Office");
    expect(names["eu-gdpr"]).toMatch(/national supervisory authority/);
  });
  it("gives the Hijri date as separate English and Arabic lines", () => {
    const sa = view.clocks.find((c) => c.packId === "sa-pdpl" && c.deadlineUtc);
    expect(sa.hijriEn).toBe("28 Jumada al-Akhirah 1448 AH (Umm al-Qura)");
    expect(sa.hijriAr).toBe("\u206728 جمادى الآخرة 1448 هـ\u2069");
  });
  it("starts 72 h regulator clocks for SDAIA and the GDPR authority, soonest first", () => {
    const fixed = view.clocks.filter((c) => c.deadlineUtc);
    expect(fixed.map((c) => [c.packId, c.hours, c.deadlineUtc])).toEqual([
      ["eu-gdpr", 72, "2026-12-08T00:10:00Z"],
      ["sa-pdpl", 72, "2026-12-08T00:10:00Z"],
    ]);
    const sa = fixed.find((c) => c.packId === "sa-pdpl");
    expect(sa.deadlineLocal).toMatch(/08 December 2026, 03:10 Asia\/Riyadh/);
    expect(sa.deadlineHijri).toMatch(/1448/);
    expect(sa.state).toBe("running");
    expect(sa.remaining).toBe("2d 0h left");
  });
  it("lists open-ended duties after the fixed ones", () => {
    const last = view.clocks[view.clocks.length - 1];
    expect(last.deadlineUtc).toBeNull();
    expect(last.state).toBe("no-fixed-deadline");
  });
  it("marks a clock due within 6 hours", () => {
    const late = assessIncident(demo, incident, new Date("2026-12-07T20:10:00Z"));
    expect(late.clocks[0].state).toBe("due-6h");
  });
  it("runs no clocks without personal data", () => {
    expect(assessIncident(demo, { ...incident, personalData: false }).clocks).toEqual([]);
  });
});

describe("automatic start from the incident label", () => {
  it("defaults the label and rejects one with spaces", async () => {
    expect(demo.incidentLabel).toBe("privacy-incident");
    expect(() => normaliseSettings({ incidentLabel: "privacy incident" })).toThrow(/label/);
  });
  it("matches the label exactly", async () => {
    const { hasIncidentLabel } = await import("../src/core.js");
    expect(hasIncidentLabel(["bug", "privacy-incident"], demo)).toBe(true);
    expect(hasIncidentLabel(["Privacy-Incident"], demo)).toBe(false);
    expect(hasIncidentLabel(undefined, demo)).toBe(false);
  });
  it("fails safe: personal data assumed, counted from issue creation, never in the future", async () => {
    const { autoIncident } = await import("../src/core.js");
    const now = new Date("2026-12-05T06:00:00Z");
    const inc = autoIncident("2026-12-05T03:10:00.000+0300", now);
    expect(inc).toMatchObject({ personalData: true, systemIds: [], auto: true, confirmed: false,
      awareAt: "2026-12-05T00:10:00.000Z" });
    expect(autoIncident("2027-01-01T00:00:00Z", now).awareAt).toBe(now.toISOString());
    expect(autoIncident("garbage", now).awareAt).toBe(now.toISOString());
  });
  it("still finds the laws from markets and controller with no system ticked", async () => {
    const { autoIncident, startCommentText } = await import("../src/core.js");
    const inc = autoIncident("2026-12-05T00:10:00Z", new Date("2026-12-05T01:00:00Z"));
    const view = assessIncident(demo, inc, new Date("2026-12-05T01:00:00Z"));
    expect(view.laws.map((l) => l.id).sort()).toEqual(["ae-pdpl", "eu-gdpr", "sa-pdpl"]);
    const text = startCommentText(view, demo);
    expect(text).toMatch(/label "privacy-incident"/);
    expect(text).toMatch(/Earliest fixed deadline: 08 December 2026, 03:10 Asia\/Riyadh/);
    expect(text).toMatch(/EU GDPR, Saudi PDPL/);
    expect(text).toMatch(/never contacts a regulator/);
  });
  it("converts the awareness time back to the settings zone for the edit form", async () => {
    const { utcToZoned } = await import("../src/core.js");
    expect(utcToZoned("2026-12-05T00:10:00.000Z", "Asia/Riyadh")).toEqual({ date: "2026-12-05", time: "03:10" });
  });
});

describe("reminders and notified clocks", () => {
  const base = { personalData: true, systemIds: ["support-transcripts"], awareAt: "2026-12-05T00:10:00.000Z" };
  it("posts nothing while more than 24 hours remain", async () => {
    const { remindersDue } = await import("../src/core.js");
    const v = assessIncident(demo, base, new Date("2026-12-06T00:10:00Z"));
    expect(remindersDue(v, base).posts).toEqual([]);
  });
  it("posts one 24-hour reminder per fixed clock, once", async () => {
    const { remindersDue } = await import("../src/core.js");
    const now = new Date("2026-12-07T02:10:00Z");
    const v = assessIncident(demo, base, now);
    const r = remindersDue(v, base);
    expect(r.posts.length).toBe(2);
    expect(r.posts[0].text).toMatch(/EU GDPR notice to the regulator \(Art\. 33\(1\)\) is due in 22h 0m, by 08 December 2026, 03:10/);
    expect(r.posts[0].text).toMatch(/Source: https:/);
    const again = remindersDue(v, { ...base, reminded: r.sent });
    expect(again.posts).toEqual([]);
  });
  it("skips straight to overdue without posting the missed stages", async () => {
    const { remindersDue } = await import("../src/core.js");
    const v = assessIncident(demo, base, new Date("2026-12-09T00:00:00Z"));
    const r = remindersDue(v, base);
    expect(r.posts.length).toBe(2);
    expect(r.posts[0].text).toMatch(/OVERDUE/);
    expect(r.sent).toContain("eu-gdpr:regulator:due-24h");
    expect(r.sent).toContain("eu-gdpr:regulator:overdue");
  });
  it("a clock marked notified shows who and when, and gets no reminders", async () => {
    const { remindersDue } = await import("../src/core.js");
    const inc = { ...base, done: { "eu-gdpr:regulator": { by: "acc-1", at: "2026-12-06T10:00:00Z" } } };
    const v = assessIncident(demo, inc, new Date("2026-12-09T00:00:00Z"));
    const gdpr = v.clocks.find((c) => c.packId === "eu-gdpr" && c.audience === "regulator");
    expect(gdpr.state).toBe("notified");
    expect(gdpr.notified.at).toBe("2026-12-06T10:00:00Z");
    const r = remindersDue(v, inc);
    expect(r.posts.length).toBe(1);
    expect(r.posts[0].text).toMatch(/Saudi PDPL/);
  });
});

describe("facts the Rovo agent may repeat", () => {
  const inc = { personalData: true, systemIds: ["support-transcripts"], awareAt: "2026-12-05T00:10:00.000Z",
    auto: true, confirmed: false };
  const issue = { key: "KAN-9", summary: "Transcripts exposed", status: "To Do" };
  it("lists every deadline with article, source and the unconfirmed flag", async () => {
    const { clockFactsText } = await import("../src/core.js");
    const v = assessIncident(demo, inc, new Date("2026-12-06T00:10:00Z"));
    const t = clockFactsText(issue, inc, v);
    expect(t).toMatch(/NOT YET CONFIRMED/);
    expect(t).toMatch(/EU GDPR Art\. 33\(1\), notice to the regulator: due 08 December 2026, 03:10 Asia\/Riyadh \(UTC\+3\) \(UTC 2026-12-08T00:10:00Z\); running, 2d 0h left/);
    expect(t).toMatch(/Source: https:\/\/eur-lex/);
    expect(t).toMatch(/Engineering aid, not legal advice/);
  });
  it("says plainly when no clock runs", async () => {
    const { clockFactsText } = await import("../src/core.js");
    expect(clockFactsText(issue, null, null)).toMatch(/no breach clock is running/);
  });
  it("orders the board by the soonest open deadline and flags unconfirmed clocks", async () => {
    const { boardText } = await import("../src/core.js");
    const now = new Date("2026-12-06T00:10:00Z");
    const early = { ...inc, awareAt: "2026-12-04T00:10:00.000Z", confirmed: true };
    const rows = [
      { issue: { key: "KAN-2", summary: "later" }, incident: inc, view: assessIncident(demo, inc, now) },
      { issue: { key: "KAN-3", summary: "sooner" }, incident: early, view: assessIncident(demo, early, now) },
    ];
    const t = boardText(rows).split("\n");
    expect(t[0]).toMatch(/^- KAN-3 title "sooner": next: EU GDPR/);
    expect(t[1]).toMatch(/KAN-2 title "later" \[needs confirmation\]/);
    expect(boardText([])).toMatch(/No open breach clocks/);
  });
});

describe("judge mode demo incidents", () => {
  it("shows every clock state at once", async () => {
    const { DEMO_INCIDENTS, demoIncidentRecord } = await import("../src/core.js");
    const now = new Date("2026-12-10T12:00:00Z");
    const full = normaliseSettings(DEMO_SETTINGS);   // judge mode loads DORA too
    const views = DEMO_INCIDENTS.map((d) => assessIncident(full, demoIncidentRecord(d, now), now));
    const states = views.map((v) => {
      const open = v.clocks.filter((c) => c.deadlineUtc && c.state !== "notified");
      return open.length ? open[0].state : (v.clocks.length ? "open-ended" : "no-clock");
    });
    expect(states).toEqual(["due-24h", "due-6h", "overdue", "due-6h", "no-clock", "running"]);
    // The unconfirmed phishing incident: DORA initial notification fail safe, 4 hours from awareness.
    const phishing = views[3].clocks[0];
    expect([phishing.packId, phishing.assumed, phishing.remaining]).toEqual(["eu-dora-initial", "determination", "2h 0m left"]);
    // The payment outage: initial notification filed, intermediate report running, no privacy clock.
    const outage = views[5].clocks.map((c) => [c.packId, c.state]);
    expect(outage).toEqual([["eu-dora-initial", "notified"], ["eu-dora-intermediate", "running"], ["eu-dora-final", "running"],
      ["eu-dora-clients", "no-fixed-deadline"]]);
    expect(views[5].clocks[1].deadlineUtc).toBe("2026-12-12T09:00:00Z");   // 72 h after the filing 27 h ago
  });
});
