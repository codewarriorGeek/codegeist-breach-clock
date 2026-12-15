import { describe, expect, it } from "vitest";
import { approvalState, approve, requireApprovalToFile } from "../src/approvals.js";

const settings = { dpoContact: "", requireApproval: true };
const key = "eu-gdpr:regulator";
const incident = { personalData: true, awareAt: "2026-12-05T03:10:00Z", systemIds: ["crm"],
  drafts: { [key]: { pageId: "p1", at: "2026-12-05T05:00:00.000Z", by: "drafter", url: "https://x.atlassian.net/wiki/p1" } } };

describe("four-eyes approval", () => {
  it("the drafter cannot approve; a second person can", () => {
    expect(() => approve(incident, settings, key, "drafter")).toThrow(/four-eyes/);
    const ok = approve(incident, settings, key, "reviewer", new Date("2026-12-05T06:00:00Z"));
    expect(approvalState(ok, settings, key)).toMatchObject({ status: "approved", approval: { by: "reviewer", pageId: "p1" } });
  });
  it("no draft, no approval; no signed-in person, no approval", () => {
    expect(() => approve(incident, settings, "sa-pdpl:regulator", "reviewer")).toThrow(/no draft/);
    expect(() => approve(incident, settings, key, null)).toThrow(/signed-in/);
  });
  it("lapses when the draft is redone or the facts change", () => {
    const ok = approve(incident, settings, key, "reviewer");
    const redrafted = { ...ok, drafts: { [key]: { ...ok.drafts[key], pageId: "p2", at: "2026-12-05T07:00:00.000Z" } } };
    expect(approvalState(redrafted, settings, key).status).toBe("stale");
    const newFacts = { ...ok, systemIds: ["crm", "core-banking"] };
    expect(approvalState(newFacts, settings, key).status).toBe("stale");
    const newDuty = { ...ok, regimes: { "eu-dora": { reportable: true, determinedAt: null } } };
    expect(approvalState(newDuty, settings, key).status).toBe("stale");
  });
  it("filing is refused without a current approval only when settings require it", () => {
    expect(() => requireApprovalToFile(incident, settings, key)).toThrow(/require a second person/);
    expect(() => requireApprovalToFile(incident, { ...settings, requireApproval: false }, key)).not.toThrow();
    const ok = approve(incident, settings, key, "reviewer");
    expect(() => requireApprovalToFile(ok, settings, key)).not.toThrow();
    expect(() => requireApprovalToFile({ ...ok, awareAt: "2026-12-05T02:00:00Z" }, settings, key)).toThrow(/out of date/);
  });
});
