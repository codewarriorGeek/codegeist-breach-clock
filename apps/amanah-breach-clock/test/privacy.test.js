import { describe, expect, it } from "vitest";
import { accountsIn, reportAndEraseClosedAccounts, scrubAccounts } from "../src/privacy.js";
import { verifyHistory } from "../src/history.js";

const A = "5b10a2844c20165700ede21g"; // stays open
const B = "712020:closed-account-b";  // closed
const NOW = new Date("2026-12-10T12:00:00.000Z");

const record = () => ({
  personalData: true, systemIds: ["crm"], awareAt: "2026-12-08T10:00:00.000Z",
  startedBy: B, startedAt: "2026-12-08T10:05:00.000Z",
  confirmedBy: A, confirmedAt: "2026-12-08T11:00:00.000Z",
  done: { "gdpr:regulator": { by: B, at: "2026-12-09T09:00:00.000Z" } },
  drafts: { "gdpr:regulator": { pageId: "1", by: A, at: "2026-12-08T12:00:00.000Z" } },
  answers: { what_happened: { value: "Laptop stolen", by: B, at: "2026-12-08T13:00:00.000Z", sourceKey: "DP-9" } },
  audit: [{ at: "2026-12-08T10:05:00.000Z", by: B, what: "Clock started in the panel" },
    { at: "2026-12-08T11:00:00.000Z", by: A, what: "Facts confirmed" }],
});

describe("closed Atlassian accounts (personal data reporting)", () => {
  it("finds every stored account ID with the last time it was stored", () => {
    const found = accountsIn(record(), NOW.toISOString());
    expect([...found.keys()].sort()).toEqual([A, B].sort());
    expect(found.get(B)).toBe("2026-12-09T09:00:00.000Z");
    expect(found.get(A)).toBe("2026-12-08T12:00:00.000Z");
  });

  it("the privacy lead in the settings is found, with the fallback time", () => {
    const found = accountsIn({ markets: ["EU"], factOwner: A }, NOW.toISOString());
    expect(found.get(A)).toBe(NOW.toISOString());
  });

  it("ignores values that are not account IDs and fields that do not hold one", () => {
    const found = accountsIn({ by: "not an id!", title: B, startedBy: null, audit: [{ by: 42 }] }, NOW.toISOString());
    expect(found.size).toBe(0);
  });

  it("erases only the closed account, everywhere it appears, and keeps everything else", () => {
    const { value, removed } = scrubAccounts(record(), new Set([B]));
    expect(removed).toBe(4);
    expect(JSON.stringify(value)).not.toContain(B);
    expect(value.startedBy).toBeNull();
    expect(value.confirmedBy).toBe(A);
    expect(value.done["gdpr:regulator"]).toEqual({ by: null, at: "2026-12-09T09:00:00.000Z" });
    expect(value.answers.what_happened.value).toBe("Laptop stolen");
    expect(value.audit[0]).toEqual({ at: "2026-12-08T10:05:00.000Z", by: null, what: "Clock started in the panel" });
  });

  it("reports all accounts, erases closed ones in records and settings, and notes it in the history", async () => {
    const saved = {};
    let savedSettings = null;
    let reported = null;
    const r = await reportAndEraseClosedAccounts({
      listIncidents: async () => [{ issueId: "10001", incident: record() },
        { issueId: "10002", incident: { personalData: true, startedBy: A, startedAt: "2026-12-07T08:00:00.000Z" } }],
      saveIncident: async (id, inc) => { saved[id] = inc; },
      getSettings: async () => ({ markets: ["EU"], factOwner: B }),
      saveSettings: async (s) => { savedSettings = s; },
      report: async (accounts) => { reported = accounts; return [{ accountId: A, status: "updated" }, { accountId: B, status: "closed" }]; },
      now: NOW,
    });
    expect(reported.map((a) => a.accountId).sort()).toEqual([A, B].sort());
    expect(r).toEqual({ reported: 2, closed: 1, incidentsChanged: 1, settingsChanged: true });
    expect(Object.keys(saved)).toEqual(["10001"]);
    expect(JSON.stringify(saved["10001"])).not.toContain(B);
    const last = saved["10001"].audit.at(-1);
    expect(verifyHistory(saved["10001"].audit).ok).toBe(true);
    expect(last).toMatchObject({ at: NOW.toISOString(), by: null,
      what: "Removed 4 references to a closed Atlassian account (personal data erasure)" });
    expect(savedSettings).toEqual({ markets: ["EU"], factOwner: null });
  });

  it("changes nothing when no account is closed, and does not call Atlassian when there are none", async () => {
    let calls = 0;
    const io = (incidents) => ({
      listIncidents: async () => incidents,
      saveIncident: async () => { throw new Error("should not save"); },
      getSettings: async () => null,
      saveSettings: async () => { throw new Error("should not save"); },
      report: async () => { calls += 1; return []; },
      now: NOW,
    });
    expect(await reportAndEraseClosedAccounts(io([{ issueId: "1", incident: record() }])))
      .toEqual({ reported: 2, closed: 0, incidentsChanged: 0, settingsChanged: false });
    expect(await reportAndEraseClosedAccounts(io([{ issueId: "2", incident: { personalData: true, startedBy: null } }])))
      .toEqual({ reported: 0, closed: 0, incidentsChanged: 0, settingsChanged: false });
    expect(calls).toBe(1);
  });

  it("ignores a closed status for an account the app did not report", async () => {
    const r = await reportAndEraseClosedAccounts({
      listIncidents: async () => [{ issueId: "1", incident: record() }],
      saveIncident: async () => { throw new Error("should not save"); },
      getSettings: async () => null, saveSettings: async () => {},
      report: async () => [{ accountId: "someone-else", status: "closed" }],
      now: NOW,
    });
    expect(r.closed).toBe(0);
  });

  it("erases fact-task assignees too, and scrubs a fresh read of the record", async () => {
    const saved = {};
    const fresh = { ...record(), factTasks: { what_happened: { issueKey: "DP-14", assignee: B, at: "2026-12-09T09:00:00.000Z" } },
      done: { "gdpr:regulator": { by: A, at: "2026-12-10T09:00:00.000Z" } } };
    const r = await reportAndEraseClosedAccounts({
      listIncidents: async () => [{ issueId: "1", incident: record() }],
      getIncident: async () => fresh,
      saveIncident: async (id, inc) => { saved[id] = inc; },
      getSettings: async () => null, saveSettings: async () => {},
      report: async () => [{ accountId: B, status: "closed" }],
      now: NOW,
    });
    expect(r.incidentsChanged).toBe(1);
    expect(JSON.stringify(saved["1"])).not.toContain(B);
    expect(saved["1"].factTasks.what_happened.assignee).toBeNull();
    expect(saved["1"].done["gdpr:regulator"].by).toBe(A); // the newer change is kept
  });
});
