import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, normaliseSettings } from "../src/core.js";
import {
  checkDataTransfer, dataMapText, incidentFields, lawsForSystem, privacyReviewFields, resolveDestination,
  resolveSources,
} from "../src/mcp.js";

// The demo company's privacy settings, without the reporting duties added on 15 Dec (DORA):
// these tests and the controls registered on 9 Dec are about the privacy laws.
const PRIVACY_DEMO = { ...DEMO_SETTINGS, regimes: [] };

const settings = normaliseSettings(PRIVACY_DEMO);

describe("MCP tools", () => {
  it("finds Data Map systems by name, short name or id, and bare regions", () => {
    expect(resolveSources(settings, "Support transcripts, crm, core-banking, us-west-2").map((s) => s.region))
      .toEqual(["eu-central-1", "me-central-1", "me-central2", "us-west-2"]);
    expect(() => resolveSources(settings, "Payroll")).toThrow(/not a system in the Data Map/);
    expect(resolveDestination("US")).toMatchObject({ country: "US" });
    expect(resolveDestination("me-central-1")).toMatchObject({ country: "AE" });
    expect(() => resolveDestination("the cloud")).toThrow(/not a known cloud region/);
  });

  it("Saudi and EU customer data to an AI service in us-east-1 needs a mechanism, with fixes", () => {
    const r = checkDataTransfer(settings, { from: "Support transcripts, CRM", to: "us-east-1", purpose: "AI summaries of support tickets" });
    expect(r.status).toBe("needs-mechanism");
    expect(r.text).toMatch(/EU GDPR: NEEDS A TRANSFER MECHANISM/);
    expect(r.text).toMatch(/Saudi PDPL: NEEDS A TRANSFER MECHANISM/);
    expect(r.text).toMatch(/Fixes, least disruptive first/);
    expect(r.text).toMatch(/pseudonymise/);
    expect(r.text).not.toMatch(/endpoint endpoint/);
    expect(r.text).toMatch(/Engineering aid, not legal advice/);
  });

  it("no personal data needs no transfer assessment", () => {
    const r = checkDataTransfer(settings, { from: "Product analytics", to: "US", personalData: false });
    expect(r.status).toBe("allowed");
  });

  it("explains laws for a system in plain words", () => {
    const text = lawsForSystem(settings, { system: "Core banking ledger" });
    expect(text).toMatch(/Saudi PDPL/);
    expect(text).toMatch(/An affected system runs in me-central2/);
    expect(text).not.toMatch(/amanah\.yml/);
  });

  it("lists the Data Map", () => {
    expect(dataMapText(settings)).toMatch(/Core banking ledger: me-central2 \(Saudi Arabia\)/);
    expect(dataMapText(normaliseSettings({}))).toMatch(/empty/);
  });

  it("review and incident tickets carry the check and the incident label", () => {
    const check = checkDataTransfer(settings, { from: "CRM", to: "us-east-1" });
    const review = privacyReviewFields({ summary: "AI summariser", details: "Ticket text only", check });
    expect(review.summary).toBe("Privacy review: AI summariser");
    expect(JSON.stringify(review.description)).toMatch(/transfer check/);
    const incident = incidentFields(settings, { summary: "Laptop with CRM export stolen" });
    expect(incident.labels).toEqual(["privacy-incident"]);
    expect(() => incidentFields(settings, { summary: " " })).toThrow(/summary/);
  });
});
