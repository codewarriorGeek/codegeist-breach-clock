import { describe, expect, it } from "vitest";
import { DEMO_SETTINGS, assessIncident, normaliseSettings } from "../src/core.js";
import { withAudit } from "../src/readiness.js";
import { buildRegister, dutyLines, registerRow, registerRows } from "../src/register.js";

const NOW = new Date("2026-12-20T12:00:00Z");
const settings = normaliseSettings(DEMO_SETTINGS);

function item(key, incident, summary = "Incident") {
  return { issue: { key, summary }, incident, view: assessIncident(settings, incident, NOW) };
}

const base = { personalData: true, systemIds: ["core-banking"], awareAt: "2026-12-19T10:00:00.000Z",
  startedAt: "2026-12-19T10:00:00.000Z", auto: false, confirmed: true };
const open = item("KAN-1", base, "Ledger export <shared> by public link");
const filed = item("KAN-2", withAudit({ ...base, awareAt: "2026-12-18T10:00:00.000Z",
  done: { "sa-pdpl:regulator": { at: "2026-12-19T09:00:00.000Z", by: "dpo-1" } },
  answers: { what_happened: { value: "A ledger export was shared by public link." } } }, "dpo-1", "Marked filed"));
const noData = item("KAN-3", { ...base, personalData: false, systemIds: [], regimes: { "eu-dora": { reportable: false, determinedAt: "2026-12-19T11:00:00.000Z" } } });
const drill = item("KAN-4", { ...base, drill: true });

describe("breach register", () => {
  it("lists what was owed, to whom and what happened to it", () => {
    const lines = dutyLines(filed.view);
    const saudi = lines.find((l) => l.what.startsWith("Saudi PDPL"));
    expect(saudi.state).toBe("filed");
    expect(saudi.text).toBe("filed 2026-12-19 09:00 UTC, 2d 1h early");
    expect(lines.some((l) => l.state === "open" && /due 20\d\d-/.test(l.text))).toBe(true);
  });

  it("records an incident that needed no notice, with the reason", () => {
    const row = registerRow(noData);
    expect(row.outcome).toBe("Not notified: no personal data involved and no reporting duty applies.");
    expect(row.duties).toEqual([{ what: "EU DORA", state: "not-reportable", text: "recorded by a person as not reportable on 2026-12-19 11:00 UTC" }]);
  });

  it("flags an overdue notice", () => {
    const late = item("KAN-5", { ...base, awareAt: "2026-12-10T10:00:00.000Z" });
    expect(registerRow(late).outcome).toBe("A notice is overdue.");
  });

  it("puts the newest first and leaves drills out", () => {
    const { rows, drills } = registerRows([filed, drill, open]);
    expect(rows.map((r) => r.key)).toEqual(["KAN-1", "KAN-2"]);
    expect(drills).toBe(1);
  });

  it("reports the history check of each incident", () => {
    expect(registerRow(filed).history).toMatchObject({ entries: 1, ok: true });
    const broken = item("KAN-6", { ...filed.incident, audit: [{ ...filed.incident.audit[0], what: "edited later" }] });
    expect(registerRow(broken).history.ok).toBe(false);
  });

  it("builds a Confluence draft that escapes text and marks missing facts", () => {
    const { rows, drills } = registerRows([open, filed, noData, drill]);
    const page = buildRegister({ rows, drills, hidden: 2, now: NOW, disclaimer: "Engineering aid, not legal advice." });
    expect(page.title).toBe("Breach register as at 2026-12-20 12:00 UTC (draft)");
    expect(page.count).toBe(3);
    expect(page.body).toContain("Ledger export &lt;shared&gt; by public link");
    expect(page.body).not.toContain("<shared>");
    expect(page.body).toContain("1 practice drill(s) left out; 2 incident(s) you cannot see in Jira left out");
    expect(page.body).toContain("A ledger export was shared by public link.");
    expect(page.body).toContain("<em>not recorded yet</em>");
    expect(page.body).toContain("tamper check passed");
    expect(page.body).toContain("GDPR Art. 33(5)");
  });

  it("says so when there is nothing to list", () => {
    const page = buildRegister({ rows: [], now: NOW });
    expect(page.count).toBe(0);
    expect(page.body).toContain("No incidents are recorded yet.");
  });
});
