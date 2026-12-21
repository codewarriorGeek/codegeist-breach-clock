/**
 * Settings changes never change an incident silently (security finding M3):
 *   a confirmed incident keeps the systems as they were confirmed;
 *   a settings save that changes an incident's laws leaves a history entry and one comment;
 *   every save is logged with who, when and which settings, never their values.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const kv = new Map();
vi.mock("@forge/kvs", () => ({
  kvs: {
    get: async (k) => kv.get(k),
    set: async (k, v) => { kv.set(k, v); },
    delete: async (k) => { kv.delete(k); },
  },
}));
vi.mock("@forge/api", () => {
  const request = async () => ({ status: 200, ok: true, json: async () => ({}), text: async () => "" });
  const route = (strings, ...values) => strings.reduce((a, s, i) => a + s + (i < values.length ? encodeURIComponent(values[i]) : ""), "");
  return { default: { asApp: () => ({ requestJira: request }), asUser: () => ({ requestJira: request }) }, route };
});

const { assessIncident, autoIncident, clockFactsText, lawsInScope, normaliseSettings, snapshotSystems, stampScope } = await import("../src/core.js");
const { verifyHistory } = await import("../src/history.js");
const { reportAndEraseClosedAccounts } = await import("../src/privacy.js");
const { confirmResponse, startResponse } = await import("../src/respond.js");
const store = await import("../src/store.js");
const { affectedOwners } = await import("../src/teams.js");
const { SCOPE_NOW, changedFields, logEntry, recordScopeChanges, runReminders, touchesScope } = await import("../src/watch.js");

const NOW = new Date("2026-12-20T12:00:00Z");
// Saudi PDPL applies here only through where "Core banking" stores its data.
const SETTINGS = normaliseSettings({ markets: ["DE"], controllerCountry: "DE", timeZone: "Europe/Berlin", systems: [
  { id: "core-banking", name: "Core banking", region: "me-central2", categories: ["accounts"], owner: "owner-1" },
  { id: "crm", name: "CRM", region: "eu-central-1", categories: ["contacts"] },
] });
const WITHOUT_BANKING = normaliseSettings({ ...SETTINGS, systems: SETTINGS.systems.filter((s) => s.id !== "core-banking") });
const base = { personalData: true, awareAt: "2026-12-19T10:00:00.000Z", startedAt: "2026-12-19T10:00:00.000Z", auto: false };
const confirmed = (systemIds, settings = SETTINGS) => ({ ...base, systemIds, confirmed: true,
  confirmedAt: "2026-12-19T11:00:00.000Z", systemsSnapshot: snapshotSystems(settings, systemIds) });

/** In-memory stand-in for Forge storage and Jira comments, shaped like watch.js expects. */
function fakeIO(records) {
  const db = new Map(Object.entries(records));
  const comments = [];
  return {
    db, comments,
    listIncidents: async () => [...db].map(([issueId, incident]) => ({ issueId, incident })),
    getIncident: async (id) => { const r = db.get(id); return r && !r.reset ? r : null; },
    putIncident: async (id, record) => { db.set(id, record); return record; },
    getRaw: async (id) => db.get(id),
    setRaw: async (id, record) => { db.set(id, record); },
    postComment: async (id, text) => { comments.push({ id, text }); return true; },
  };
}

beforeEach(() => { kv.clear(); });

describe("the systems of a confirmed incident", () => {
  it("are kept as confirmed: removing one from the Data Map does not drop Saudi PDPL", () => {
    const incident = confirmed(["core-banking"]);
    expect(incident.systemsSnapshot).toEqual([{ id: "core-banking", name: "Core banking", region: "me-central2", categories: ["accounts"] }]);
    expect(lawsInScope(assessIncident(SETTINGS, incident, NOW))).toEqual(["EU GDPR", "Saudi PDPL"]);
    const after = assessIncident(WITHOUT_BANKING, incident, NOW);
    expect(lawsInScope(after)).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(after.systems.map((s) => s.name)).toEqual(["Core banking"]);
    expect(after.systemsRecorded).toEqual({ at: "2026-12-19T11:00:00.000Z", changed: true });
    expect(clockFactsText({ key: "PRIV-1", summary: "x", status: "Open" }, incident, after)).toContain("the Data Map has changed since");
  });

  it("do not move when the system's region is edited later", () => {
    const moved = normaliseSettings({ ...SETTINGS, systems: SETTINGS.systems.map((s) => (s.id === "core-banking" ? { ...s, region: "eu-central-1" } : s)) });
    expect(lawsInScope(assessIncident(moved, confirmed(["core-banking"]), NOW))).toEqual(["EU GDPR", "Saudi PDPL"]);
  });

  it("never carry the owner, and an older record without a snapshot behaves as before", () => {
    expect(JSON.stringify(confirmed(["core-banking"]).systemsSnapshot)).not.toContain("owner-1");
    const old = { ...base, systemIds: ["core-banking"], confirmed: true };
    expect(lawsInScope(assessIncident(SETTINGS, old, NOW))).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(lawsInScope(assessIncident(WITHOUT_BANKING, old, NOW))).toEqual(["EU GDPR"]);
    expect(assessIncident(SETTINGS, old, NOW).systemsRecorded).toBeNull();
  });

  it("stay tickable at a later confirmation, and the owner comes from today's Data Map only", () => {
    const incident = confirmed(["core-banking", "crm"]);
    // Confirming again after "Core banking" left the Data Map keeps the data recorded then.
    const again = snapshotSystems(WITHOUT_BANKING, ["core-banking", "crm"], incident.systemsSnapshot);
    expect(again.map((s) => s.id).sort()).toEqual(["core-banking", "crm"]);
    expect(again.find((s) => s.id === "core-banking").region).toBe("me-central2");
    // Unticked systems are not kept.
    expect(snapshotSystems(WITHOUT_BANKING, ["crm"], incident.systemsSnapshot).map((s) => s.id)).toEqual(["crm"]);
    expect(affectedOwners(SETTINGS, incident).map((o) => o.accountId)).toEqual(["owner-1"]);
    expect(affectedOwners(WITHOUT_BANKING, incident)).toEqual([]);
  });

  it("an automatic clock nobody confirmed still follows the live Data Map", () => {
    const auto = autoIncident("2026-12-19T10:00:00.000Z", NOW);
    expect(lawsInScope(assessIncident(SETTINGS, auto, NOW))).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(lawsInScope(assessIncident(WITHOUT_BANKING, auto, NOW))).toEqual(["EU GDPR"]);
  });

  it("are snapshotted when the agent confirms, and a copy on the issue is only believed when well formed", async () => {
    let saved = null;
    const io = {
      issue: { id: "1", key: "PRIV-1", summary: "Core banking statements sent to the wrong client", description: "", created: "2026-12-19T10:00:00.000Z" },
      invoker: "person-1", loadSettings: async () => SETTINGS, canEdit: async () => true,
      getIncident: async () => saved, setIncident: async (r) => { saved = r; },
      createDraft: async () => ({ id: "9", url: "https://example.atlassian.net/wiki/x" }), comment: async () => true,
    };
    await startResponse(io, { now: NOW });
    expect(saved.lawsSeen).toEqual(["EU GDPR", "Saudi PDPL"]); // all systems assumed until confirmed
    await confirmResponse(io, "2", { now: NOW }); // system 2 is the CRM
    expect(saved.systemsSnapshot).toEqual([{ id: "crm", name: "CRM", region: "eu-central-1", categories: ["contacts"] }]);
    expect(saved.lawsSeen).toEqual(["EU GDPR"]);
    expect(saved.audit.at(-1).what).toContain("laws in scope were EU GDPR, Saudi PDPL; now EU GDPR");

    const copy = store.incidentCopy({ ...confirmed(["core-banking"]), lawsSeen: ["EU GDPR"], closedNotice: { at: "x", count: 1 } });
    expect(copy.lawsSeen).toBeUndefined();
    expect(copy.closedNotice).toBeUndefined();
    expect(store.fromCopy(copy).systemsSnapshot).toEqual(confirmed(["core-banking"]).systemsSnapshot);
    const forged = { ...copy, systemsSnapshot: [{ id: "core-banking", name: "Core banking", region: "not-a-region", categories: [] }] };
    expect(store.fromCopy(forged).systemsSnapshot).toBeUndefined();
  });
});

describe("a settings save that changes an incident's laws", () => {
  const withSaudi = normaliseSettings({ ...SETTINGS, markets: ["DE", "SA"] });

  it("leaves exactly one history entry and one comment on the affected incident, none on the other", async () => {
    // "crm-case" gains Saudi PDPL with the new market; "bank-case" already had it through its system.
    const io = fakeIO({
      "crm-case": stampScope(SETTINGS, confirmed(["crm"]), NOW),
      "bank-case": stampScope(SETTINGS, confirmed(["core-banking"]), NOW),
      gone: { reset: true, audit: [] },
    });
    const r = await recordScopeChanges(io, { before: SETTINGS, after: withSaudi, by: "admin-1", now: NOW });
    expect(r).toEqual({ changed: 1, recorded: 1, later: 0 });
    const changed = io.db.get("crm-case");
    expect(changed.audit).toHaveLength(1);
    expect(changed.audit[0]).toMatchObject({ by: "admin-1", what: "Settings change: laws in scope were EU GDPR; now EU GDPR, Saudi PDPL" });
    expect(verifyHistory(changed.audit).complete).toBe(true);
    expect(changed.lawsSeen).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(io.comments).toHaveLength(1);
    expect(io.comments[0]).toMatchObject({ id: "crm-case" });
    expect(io.comments[0].text).toContain("Before: EU GDPR. Now: EU GDPR, Saudi PDPL.");
    expect(io.db.get("bank-case").audit).toBeUndefined();

    // The hourly job then finds nothing left to record: no second entry, no second comment.
    const hourly = await runReminders({ ...io, settings: withSaudi, statusCategory: async () => "new", now: NOW });
    expect(hourly.scopeChanges).toBe(0);
    expect(io.db.get("crm-case").audit).toHaveLength(1);
    expect(io.comments).toHaveLength(1);
  });

  it("writes the history entry but no comment when every notice is already filed", async () => {
    const at = "2026-12-19T12:00:00.000Z";
    const filed = { ...stampScope(withSaudi, confirmed(["crm"], withSaudi), NOW), done: Object.fromEntries(
      ["eu-gdpr:regulator", "eu-gdpr:individuals", "sa-pdpl:regulator", "sa-pdpl:individuals"].map((k) => [k, { by: "p", at }])) };
    expect(assessIncident(withSaudi, filed, NOW).clocks.every((c) => c.state === "notified")).toBe(true);
    const io = fakeIO({ old: filed });
    // The market is removed again: Saudi PDPL leaves the scope of an incident that is finished.
    const r = await recordScopeChanges(io, { before: withSaudi, after: SETTINGS, by: "admin-1", now: NOW });
    expect(r).toEqual({ changed: 1, recorded: 1, later: 0 });
    expect(io.db.get("old").audit.at(-1).what).toBe("Settings change: laws in scope were EU GDPR, Saudi PDPL; now EU GDPR");
    expect(io.comments).toHaveLength(0);
  });

  it("handles the newest incidents now and leaves the rest marked for the hourly job, which records each once", async () => {
    const records = {};
    for (let i = 0; i < SCOPE_NOW + 3; i += 1) {
      records[`i${i}`] = { ...confirmed(["crm"]), awareAt: new Date(Date.parse("2026-12-10T00:00:00Z") + i * 3_600_000).toISOString() };
    }
    const io = fakeIO(records);
    const r = await recordScopeChanges(io, { before: SETTINGS, after: withSaudi, by: "admin-1", now: NOW });
    expect(r).toEqual({ changed: SCOPE_NOW + 3, recorded: SCOPE_NOW, later: 3 });
    expect(io.comments).toHaveLength(SCOPE_NOW);
    // The three oldest wait, remembering the laws they had.
    expect(io.db.get("i0").lawsSeen).toEqual(["EU GDPR"]);
    expect(io.db.get("i0").audit).toBeUndefined();
    const hourly = await runReminders({ ...io, settings: withSaudi, statusCategory: async () => "new",
      lastSettingsChange: { at: NOW.toISOString(), by: "admin-1" }, now: NOW });
    expect(hourly.scopeChanges).toBe(3);
    expect(io.db.get("i0").audit.filter((e) => e.what.startsWith("Settings change:"))).toHaveLength(1);
    expect(io.db.get("i0").audit[0].by).toBe("admin-1");
    const perIssue = io.comments.filter((c) => c.text.includes("the settings were changed")).reduce((m, c) => m.set(c.id, (m.get(c.id) || 0) + 1), new Map());
    expect(perIssue.size).toBe(SCOPE_NOW + 3);
    expect([...perIssue.values()].every((n) => n === 1)).toBe(true);
  });

  it("a change that no settings save explains is recorded without blaming a save or a person", async () => {
    // Laws last seen after the newest logged save: something else changed them (say, a law pack).
    const io = fakeIO({ x: { ...confirmed(["crm"]), lawsSeen: ["EU GDPR", "UK GDPR"], lawsSeenAt: "2026-12-20T11:00:00.000Z" } });
    const r = await runReminders({ ...io, settings: SETTINGS, statusCategory: async () => "new",
      lastSettingsChange: { at: "2026-12-01T09:00:00.000Z", by: "admin-1" }, now: NOW });
    expect(r.scopeChanges).toBe(1);
    const entry = io.db.get("x").audit[0];
    expect(entry.by).toBeNull();
    expect(entry.what).toBe("Laws in scope changed with no settings save logged for it (the law packs may have been updated): were EU GDPR, UK GDPR; now EU GDPR");
    expect(io.comments.filter((c) => c.text.includes("no settings save is logged"))).toHaveLength(1);
    expect(io.db.get("x").lawsSeenAt).toBe(NOW.toISOString());
  });

  it("the hourly job only remembers the laws of a record it sees for the first time", async () => {
    const io = fakeIO({ first: confirmed(["crm"]) });
    const r = await runReminders({ ...io, settings: withSaudi, statusCategory: async () => "new", now: NOW });
    expect(r.scopeChanges).toBe(0);
    expect(io.db.get("first").lawsSeen).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(io.db.get("first").audit).toBeUndefined();
    expect(io.comments).toHaveLength(0);
  });

  it("one failing incident does not stop the others or fail the save", async () => {
    const io = fakeIO({ a: confirmed(["crm"]), b: confirmed(["crm"]) });
    const put = io.putIncident;
    io.putIncident = async (id, record) => { if (id === "a") throw new Error("storage is down"); return put(id, record); };
    const r = await recordScopeChanges(io, { before: SETTINGS, after: withSaudi, by: "admin-1", now: NOW });
    expect(r).toEqual({ changed: 2, recorded: 1, later: 1 });
    expect(io.db.get("b").audit).toHaveLength(1);
  });
});

describe("the settings change log", () => {
  it("names the settings that changed, never their values", () => {
    const after = normaliseSettings({ ...SETTINGS, markets: ["DE", "SA"], dpoContact: "Layla, dpo@example.com",
      systems: SETTINGS.systems.map((s) => (s.id === "crm" ? { ...s, owner: "owner-2" } : s)) });
    const fields = changedFields(SETTINGS, after);
    expect(fields.sort()).toEqual(["dpoContact", "markets", "systemOwners"]);
    expect(touchesScope(fields)).toBe(true);
    expect(touchesScope(["dpoContact", "systemOwners", "timeZone"])).toBe(false);
    expect(changedFields(SETTINGS, WITHOUT_BANKING).sort()).toEqual(["systemOwners", "systems"]);
    expect(changedFields(SETTINGS, normaliseSettings(SETTINGS))).toEqual([]);
    const entry = logEntry({ at: NOW.toISOString(), by: "admin-1", via: "settings", fields });
    expect(Object.keys(entry).sort()).toEqual(["at", "by", "fields", "via"]);
    expect(JSON.stringify(entry)).not.toMatch(/dpo@example\.com|owner-2|"SA"/);
  });

  it("keeps the last 50 saves", async () => {
    for (let i = 0; i < 60; i += 1) {
      await store.appendSettingsLog(logEntry({ at: new Date(NOW.getTime() + i * 1000).toISOString(), by: `admin-${i}`, via: "settings", fields: ["markets"] }));
    }
    const log = await store.getSettingsLog();
    expect(log).toHaveLength(store.SETTINGS_LOG_MAX);
    expect(log[0].by).toBe("admin-10");
    expect(log.at(-1).by).toBe("admin-59");
  });

  it("reports the accounts in it and erases a closed one", async () => {
    await store.saveSettingsLog([
      logEntry({ at: "2026-12-01T10:00:00.000Z", by: "gone-1", via: "settings", fields: ["markets"] }),
      logEntry({ at: "2026-12-02T10:00:00.000Z", by: "here-1", via: "demo", fields: ["systems"] }),
    ]);
    let reported = null;
    const r = await reportAndEraseClosedAccounts({
      listIncidents: async () => [], saveIncident: async () => {}, getSettings: async () => null, saveSettings: async () => {},
      getSettingsLog: store.getSettingsLog, saveSettingsLog: store.saveSettingsLog,
      report: async (accounts) => { reported = accounts; return [{ accountId: "gone-1", status: "closed" }]; }, now: NOW,
    });
    expect(reported.map((a) => a.accountId).sort()).toEqual(["gone-1", "here-1"]);
    expect(reported.find((a) => a.accountId === "gone-1").updatedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(r).toMatchObject({ reported: 2, closed: 1, logChanged: true });
    const log = await store.getSettingsLog();
    expect(log.map((e) => e.by)).toEqual([null, "here-1"]);
    expect(log[0].fields).toEqual(["markets"]);
  });
});
