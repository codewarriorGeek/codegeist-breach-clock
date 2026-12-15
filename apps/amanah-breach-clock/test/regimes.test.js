import { describe, expect, it } from "vitest";
import {
  DEMO_SETTINGS, REGIME_CHOICES, assessIncident, clockFactsText, noticeTo, normaliseSettings,
  remindersDue, whoFor,
} from "../src/core.js";
import { applyRegimeFacts } from "../src/regime-facts.js";

const settings = normaliseSettings({ ...DEMO_SETTINGS, regimes: ["eu-dora", "us-hipaa"] });
const NOW = new Date("2026-12-05T06:00:00Z");
const base = { personalData: true, systemIds: ["support-transcripts"], awareAt: "2026-12-05T03:10:00Z", confirmed: true };

describe("organisation profile", () => {
  it("offers every regime from the engine", () => {
    expect(REGIME_CHOICES.map((r) => r.id)).toEqual(
      ["eu-dora", "eu-nis2", "us-sec-8k", "us-hipaa", "us-hipaa-ba", "in-cert-in", "us-ny-dfs"]);
    expect(REGIME_CHOICES.every((r) => r.label && r.appliesTo)).toBe(true);
  });
  it("keeps the ticked duties and drops duplicates", () => {
    expect(normaliseSettings({ regimes: ["eu-nis2", "eu-nis2"] }).regimes).toEqual(["eu-nis2"]);
    expect(normaliseSettings({}).regimes).toEqual([]);
  });
});

describe("regime clocks in the incident view", () => {
  it("run next to the privacy clocks, soonest first, with stage and recipient", () => {
    const v = assessIncident(settings, base, NOW);
    expect(v.clocks[0]).toMatchObject({ packId: "eu-dora-initial", stageLabel: "initial notification",
      recipient: "DORA competent authority", assumed: "determination", state: "due-6h" });
    expect(v.clocks.some((c) => c.packId === "eu-gdpr")).toBe(true);
    expect(v.regimes.map((r) => [r.id, r.reportable])).toEqual([["eu-dora", null], ["us-hipaa", null]]);
    expect(v.regimes.find((r) => r.id === "us-hipaa").usesAffected).toBe(true);
  });
  it("a filed stage moves the next stage to 72 hours after the filing", () => {
    const v = assessIncident(settings, { ...base, done: { "eu-dora-initial:regulator": { by: "a", at: "2026-12-05T05:00:00Z" } } }, NOW);
    expect(v.clocks.find((c) => c.packId === "eu-dora-initial").state).toBe("notified");
    expect(v.clocks.find((c) => c.packId === "eu-dora-intermediate").deadlineUtc).toBe("2026-12-08T05:00:00Z");
  });
  it("wording names the stage and the recipient", () => {
    const v = assessIncident(settings, base, NOW);
    expect(noticeTo(v.clocks[0])).toBe("initial notification to the DORA competent authority");
    expect(whoFor(v.clocks[0])).toBe("DORA competent authority");
    expect(noticeTo({ audience: "regulator" })).toBe("notice to the regulator");
  });
  it("the agent's facts list the profile duties and say when a start is assumed", () => {
    const v = assessIncident(settings, base, NOW);
    const t = clockFactsText({ key: "KAN-9", summary: "Test", status: "Open" }, base, v);
    expect(t).toMatch(/Reporting duties from the organisation profile:/);
    expect(t).toMatch(/EU DORA \(major ICT-related incident; report to .*\): not decided yet, so treated as reportable \(fail safe\)/);
    expect(t).toMatch(/initial notification to the DORA competent authority: due .*Start ASSUMED at awareness/);
    expect(t).toMatch(/People affected: not recorded/);
  });
  it("reminders name the stage", () => {
    const v = assessIncident(settings, base, NOW);
    const { posts } = remindersDue(v, base);
    expect(posts[0].text).toMatch(/^Breach Clock reminder: the EU DORA initial notification to the DORA competent authority/);
  });
});

describe("recording regime facts", () => {
  const incident = { ...base, audit: [] };
  it("records a determination time in the settings zone and marks the duty reportable", () => {
    const next = applyRegimeFacts(incident, { regimeId: "eu-dora", determinedDate: "2026-12-05", determinedTime: "08:00" }, settings, "acc-1");
    expect(next.regimes["eu-dora"]).toEqual({ reportable: true, determinedAt: "2026-12-05T05:00:00.000Z" });
    expect(next.audit.at(-1)).toMatchObject({ by: "acc-1", what: "EU DORA: determined at 2026-12-05 05:00 UTC" });
    const v = assessIncident(settings, next, NOW);
    expect(v.clocks.find((c) => c.packId === "eu-dora-initial")).toMatchObject({ deadlineUtc: "2026-12-05T09:00:00Z", assumed: null });
  });
  it("not reportable removes that law's clocks; undecided brings them back", () => {
    const off = applyRegimeFacts(incident, { regimeId: "eu-dora", reportable: false }, settings, "a");
    expect(assessIncident(settings, off, NOW).clocks.some((c) => c.regimeId === "eu-dora")).toBe(false);
    const back = applyRegimeFacts(off, { regimeId: "eu-dora", reportable: null }, settings, "a");
    expect(assessIncident(settings, back, NOW).clocks.some((c) => c.regimeId === "eu-dora")).toBe(true);
  });
  it("people affected drives the HIPAA duties", () => {
    const small = applyRegimeFacts(incident, { affected: "120" }, settings, "a");
    expect(small.affected).toBe(120);
    const stages = assessIncident(settings, small, NOW).clocks.filter((c) => c.regimeId === "us-hipaa").map((c) => c.stage);
    expect(stages).toEqual(["individuals", "hhs-log"]);
  });
  it("refuses bad input", () => {
    expect(() => applyRegimeFacts(incident, { regimeId: "us-sec-8k", reportable: true }, settings, "a")).toThrow(/not in the organisation profile/);
    expect(() => applyRegimeFacts(incident, { regimeId: "eu-dora", determinedDate: "2026-12-04", determinedTime: "08:00" }, settings, "a")).toThrow(/before the time of awareness/);
    expect(() => applyRegimeFacts(incident, { regimeId: "eu-dora", determinedDate: "2099-01-01", determinedTime: "08:00" }, settings, "a")).toThrow(/future/);
    expect(() => applyRegimeFacts(incident, { affected: "12.5" }, settings, "a")).toThrow(/whole number/);
    expect(() => applyRegimeFacts(incident, {}, settings, "a")).toThrow(/Nothing to record/);
  });
});
