import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, assessIncident, normaliseSettings } from "../src/core.js";
import { buildNotice } from "../src/notice.js";
import NOTICE_CONTENTS from "../src/notice-contents.json" with { type: "json" };
import {
  drillScore, factsFingerprint, filingMargin, readiness, requiredFacts, staleDrafts, withAudit,
} from "../src/readiness.js";

// The demo company's privacy settings, without the reporting duties added on 15 Dec (DORA):
// these tests and the controls registered on 9 Dec are about the privacy laws.
const PRIVACY_DEMO = { ...DEMO_SETTINGS, regimes: [] };

const NOW = new Date("2026-12-07T12:00:00Z");
const settings = { ...normaliseSettings(PRIVACY_DEMO), noticeSpaceKey: "BREACH" };

function incident(extra = {}) {
  return { personalData: true, systemIds: ["core-banking"], awareAt: "2026-12-07T10:00:00.000Z",
    startedAt: "2026-12-07T10:00:00.000Z", auto: false, confirmed: true, confirmedBy: "dpo-1",
    confirmedAt: "2026-12-07T10:20:00.000Z", ...extra };
}

describe("filing readiness", () => {
  it("lists each required item once, with every law that needs it", () => {
    const inc = incident();
    const view = assessIncident(settings, inc, NOW);
    const items = requiredFacts({ view, incident: inc, settings });
    const keys = items.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    const contact = items.find((i) => i.key === "contact");
    expect(contact.needs.map((n) => n.law)).toEqual(expect.arrayContaining(["EU GDPR", "Saudi PDPL"]));
    expect(contact.status).toBe("known"); // the DPO contact is in the demo settings
    expect(keys).not.toContain("awareness"); // a core fact, not repeated as an item
    expect(items.find((i) => i.key === "what_happened").status).toBe("missing");
    // Synonymous items from different laws are one fact: GDPR, Saudi PDPL and UAE PDPL all need "what happened".
    expect(items.find((i) => i.key === "what_happened").needs.length).toBeGreaterThan(2);
    expect(items.length).toBeLessThan(16);
    // Delay reasons are only asked for once a deadline has passed.
    expect(keys).not.toContain("delay_reasons");
  });

  it("every clock carries the law's own words, an official link and the date it was checked", () => {
    const view = assessIncident(settings, incident(), NOW);
    expect(view.clocks.length).toBeGreaterThan(3);
    for (const c of view.clocks) {
      expect(c.quote, `${c.packId}:${c.audience}`).toBeTruthy();
      expect(c.quoteUrl).toMatch(/^https:\/\//);
      expect(c.quoteChecked).toBe("2026-12-07");
    }
    const gdpr = view.clocks.find((c) => c.packId === "eu-gdpr" && c.audience === "regulator");
    expect(gdpr.quote).toMatch(/not later than 72 hours after having become aware/);
  });

  it("counts answered and asked facts, and says what to do next", () => {
    let inc = incident();
    let r = readiness({ view: assessIncident(settings, inc, NOW), incident: inc, settings });
    expect(r.ready).toBe(false);
    expect(r.next).toMatch(/create fact tasks/);
    const before = r.done;
    inc = incident({ answers: { what_happened: { value: "Statements emailed to the wrong client", by: "ops-1",
      at: NOW.toISOString(), sourceKey: "PRIV-9" } }, factTasks: { consequences: { issueKey: "PRIV-10" } } });
    r = readiness({ view: assessIncident(settings, inc, NOW), incident: inc, settings });
    expect(r.done).toBe(before + 1);
    expect(r.items.find((i) => i.key === "consequences").status).toBe("asked");
    expect(r.percent).toBeGreaterThan(0);
    expect(r.percent).toBeLessThan(100);
  });

  it("an unconfirmed auto-started clock is not ready and asks for confirmation first", () => {
    const inc = incident({ auto: true, confirmed: false, systemIds: [] });
    const r = readiness({ view: assessIncident(settings, inc, NOW), incident: inc, settings });
    expect(r.core.every((c) => !c.confirmed)).toBe(true);
    expect(r.next).toMatch(/Confirm/);
  });

  it("answers from fact tasks go into the notice draft with their source", () => {
    const inc = incident({ answers: { what_happened: { value: "Statements emailed to the wrong client", sourceKey: "PRIV-9" } } });
    const view = assessIncident(settings, inc, NOW);
    const clock = view.clocks.find((c) => c.packId === "eu-gdpr" && c.audience === "regulator");
    const { body } = buildNotice({ view, clock, contents: NOTICE_CONTENTS["eu-gdpr"].regulator, settings, incident: inc,
      issue: { key: "PRIV-1", summary: "x" }, now: NOW });
    expect(body).toMatch(/Statements emailed to the wrong client \(from PRIV-9\)/);
  });

  it("filing margin, stale drafts and the audit trail", () => {
    const clock = { deadlineUtc: "2026-12-10T10:00:00.000Z" };
    expect(filingMargin(clock, "2026-12-07T19:30:00.000Z")).toEqual({ early: true, label: "2d 14h early" });
    expect(filingMargin(clock, "2026-12-10T15:10:00.000Z")).toEqual({ early: false, label: "5h 10m late" });
    const inc = incident();
    const fp = factsFingerprint(inc, settings);
    const drafted = { ...inc, drafts: { "eu-gdpr:regulator": { fingerprint: fp } } };
    expect(staleDrafts(drafted, settings)).toEqual([]);
    expect(staleDrafts({ ...drafted, systemIds: ["crm"] }, settings)).toEqual(["eu-gdpr:regulator"]);
    const audited = withAudit(withAudit(inc, "a", "first", NOW), "b", "second", NOW);
    expect(audited.audit.map((e) => e.what)).toEqual(["first", "second"]);
    expect(inc.audit).toBeUndefined();
  });

  it("scores a practice drill from its own timestamps", () => {
    const inc = incident({ drill: true, drafts: { "eu-gdpr:regulator": { at: "2026-12-07T11:00:00.000Z" } } });
    const view = assessIncident(settings, inc, NOW);
    const s = drillScore({ view, incident: inc, settings, now: NOW });
    expect(s.parts.map((p) => p.points).slice(0, 2)).toEqual([25, 25]); // facts in 20 min, draft in 1 h
    expect(s.score).toBeGreaterThan(50);
    expect(s.score).toBeLessThanOrEqual(100);
    const late = drillScore({ view, incident: incident({ drill: true, confirmed: false, auto: true }), settings, now: NOW });
    expect(late.parts[0].points).toBe(0);
  });
});
