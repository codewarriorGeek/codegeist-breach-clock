/**
 * The resolvers, the issue trigger and the hourly job wired to the settings-change and
 * closed-work-item checks (security findings M3 and M4), run against fakes of Forge and Jira.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const kv = new Map();
const jira = { admin: true, canEdit: true, status: "new", comments: [], calls: [] };
vi.mock("@forge/resolver", () => ({
  default: class Resolver {
    constructor() { this.defs = {}; }
    define(name, fn) { this.defs[name] = fn; }
    getDefinitions() { return this.defs; }
  },
}));
vi.mock("@forge/kvs", () => ({
  WhereConditions: { beginsWith: (prefix) => ({ prefix }) },
  kvs: {
    get: async (k) => kv.get(k),
    set: async (k, v) => { kv.set(k, v); },
    delete: async (k) => { kv.delete(k); },
    query: () => {
      let prefix = "";
      const q = {
        where: (_field, cond) => { prefix = cond.prefix; return q; },
        limit: () => q,
        cursor: () => q,
        getMany: async () => ({ results: [...kv].filter(([k]) => k.startsWith(prefix)).map(([key, value]) => ({ key, value })) }),
      };
      return q;
    },
  },
}));
vi.mock("@forge/api", () => {
  const ok = (body) => ({ status: 200, ok: true, json: async () => body, text: async () => "" });
  const request = async (path, opts = {}) => {
    const p = String(path);
    const method = opts.method || "GET";
    jira.calls.push(`${method} ${p}`);
    if (p.includes("/mypermissions")) {
      return ok({ permissions: { ADMINISTER: { havePermission: jira.admin }, EDIT_ISSUES: { havePermission: jira.canEdit },
        BROWSE_PROJECTS: { havePermission: true } } });
    }
    if (method === "POST" && p.endsWith("/comment")) {
      const body = JSON.parse(opts.body);
      jira.comments.push({ issueId: p.split("/issue/")[1].split("/")[0], text: JSON.stringify(body.body), properties: body.properties });
      return ok({});
    }
    if (method === "GET" && /\/issue\/\d+\?fields=status/.test(p)) return ok({ fields: { status: { statusCategory: { key: jira.status } } } });
    if (method === "GET" && p.includes("/properties/")) return { status: 404, ok: false, json: async () => ({}), text: async () => "" };
    return ok({});
  };
  const route = (strings, ...values) => strings.reduce((a, s, i) => a + s + (i < values.length ? encodeURIComponent(values[i]) : ""), "");
  return { default: { asApp: () => ({ requestJira: request }), asUser: () => ({ requestJira: request }) },
    route, privacy: { reportPersonalData: async () => [] } };
});

const { handler, onIssueEvent, onSchedule } = await import("../src/index.js");
const { normaliseSettings } = await import("../src/core.js");
const { verifyHistory } = await import("../src/history.js");
const { INTERNAL_COMMENT } = await import("../src/text.js");

const SETTINGS = normaliseSettings({ markets: ["DE"], controllerCountry: "DE", timeZone: "Europe/Berlin", systems: [
  { id: "core-banking", name: "Core banking", region: "me-central2", categories: ["accounts"] },
  { id: "crm", name: "CRM", region: "eu-central-1", categories: ["contacts"] },
] });
const admin = { moduleKey: "breach-clock-settings", accountId: "admin-1" };
const panel = (id) => ({ moduleKey: "breach-clock-panel", accountId: "person-1", extension: { issue: { id, key: `PRIV-${id}` } } });
const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000);
/** Date and time in Berlin, as the panel's form sends them. */
function berlin(d) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric",
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { awareDate: `${p.year}-${p.month}-${p.day}`, awareTime: `${p.hour}:${p.minute}` };
}

beforeEach(() => {
  kv.clear();
  kv.set("settings", SETTINGS);
  kv.set("privacy-check", { at: new Date().toISOString() }); // the weekly account check is not due
  Object.assign(jira, { admin: true, canEdit: true, status: "new", comments: [], calls: [] });
});

describe("confirming the facts in the panel", () => {
  it("keeps the ticked systems as they are now, and survives their removal from the Data Map", async () => {
    const model = await handler.saveIncident({ payload: { personalData: true, systemIds: ["core-banking"], ...berlin(hoursAgo(10)) }, context: panel("7") });
    expect(model.view.laws.map((l) => l.name).sort()).toEqual(["EU GDPR", "Saudi PDPL"]);
    const record = kv.get("incident:7");
    expect(record.systemsSnapshot).toEqual([{ id: "core-banking", name: "Core banking", region: "me-central2", categories: ["accounts"] }]);
    expect(record.lawsSeen).toEqual(["EU GDPR", "Saudi PDPL"]);

    // An administrator removes the system: the incident keeps Saudi PDPL, and nothing is written to it.
    const saved = await handler.saveSettings({ payload: { settings: { ...SETTINGS, systems: SETTINGS.systems.filter((s) => s.id !== "core-banking") } }, context: admin });
    expect(saved.scope).toEqual({ changed: 0, recorded: 0, later: 0 });
    const after = await handler.getIncident({ context: panel("7") });
    expect(after.view.laws.map((l) => l.name).sort()).toEqual(["EU GDPR", "Saudi PDPL"]);
    expect(after.view.systemsRecorded.changed).toBe(true);
    expect(kv.get("incident:7").audit).toHaveLength(1);

    // Confirming again keeps the removed system ticked, with the data recorded at the time.
    await handler.saveIncident({ payload: { personalData: true, systemIds: ["core-banking", "crm", "made-up"], ...berlin(hoursAgo(10)) }, context: panel("7") });
    expect(kv.get("incident:7").systemsSnapshot.map((s) => s.id).sort()).toEqual(["core-banking", "crm"]);
    expect(kv.get("incident:7").systemIds.sort()).toEqual(["core-banking", "crm"]);
  });
});

describe("saving the settings", () => {
  it("logs the save and records the change on the incident whose laws changed", async () => {
    await handler.saveIncident({ payload: { personalData: true, systemIds: ["crm"], ...berlin(hoursAgo(10)) }, context: panel("8") });
    jira.comments = [];
    const res = await handler.saveSettings({ payload: { settings: { ...SETTINGS, markets: ["DE", "SA"], dpoContact: "Layla, dpo@example.com" } }, context: admin });
    expect(res.scope).toEqual({ changed: 1, recorded: 1, later: 0 });
    expect(res.log[0]).toMatchObject({ by: "admin-1", via: "settings" });
    expect(res.log[0].fields.sort()).toEqual(["dpoContact", "markets"]);
    expect(JSON.stringify(kv.get("settings:log"))).not.toContain("dpo@example.com");

    const record = kv.get("incident:8");
    expect(record.audit.at(-1)).toMatchObject({ by: "admin-1", what: "Settings change: laws in scope were EU GDPR; now EU GDPR, Saudi PDPL" });
    expect(verifyHistory(record.audit).complete).toBe(true);
    expect(jira.comments).toHaveLength(1);
    expect(jira.comments[0]).toMatchObject({ issueId: "8", properties: INTERNAL_COMMENT });
    expect(jira.comments[0].text).toContain("the settings were changed");

    // Saving the same settings again changes nothing and logs nothing.
    const again = await handler.saveSettings({ payload: { settings: res.settings }, context: admin });
    expect(again.scope.changed).toBe(0);
    expect(kv.get("settings:log")).toHaveLength(1);
    expect((await handler.getSettings({ context: admin })).log).toHaveLength(1);
  });

  it("is refused, and nothing is logged, for a person who is not an administrator or not on the admin page", async () => {
    jira.admin = false;
    await expect(handler.saveSettings({ payload: { settings: { ...SETTINGS, markets: [] } }, context: admin })).rejects.toThrow(/Only a Jira administrator/);
    jira.admin = true;
    await expect(handler.saveSettings({ payload: { settings: { ...SETTINGS, markets: [] } }, context: { ...admin, moduleKey: "breach-clock-panel" } }))
      .rejects.toThrow(/only be changed from the Jira admin page/);
    await expect(handler.getSettings({ context: { ...admin, moduleKey: "breach-clock-panel" } })).rejects.toThrow();
    expect(kv.get("settings:log")).toBeUndefined();
    expect(kv.get("settings").markets).toEqual(["DE"]);
  });
});

describe("closing the work item", () => {
  it("is noticed from the issue event: one internal comment and one history entry, reminders go on", async () => {
    await handler.saveIncident({ payload: { personalData: true, systemIds: ["crm"], ...berlin(hoursAgo(80)) }, context: panel("9") });
    jira.comments = [];
    const event = { eventType: "avi:jira:updated:issue", issue: { id: "9", fields: { status: { statusCategory: { key: "done" } } } } };
    await onIssueEvent(event);
    await onIssueEvent(event);
    expect(jira.comments).toHaveLength(1);
    expect(jira.comments[0]).toMatchObject({ issueId: "9", properties: INTERNAL_COMMENT });
    expect(jira.comments[0].text).toContain("was closed with 1 notice not recorded as filed");
    const record = kv.get("incident:9");
    expect(record.closedNotice.count).toBe(1);
    expect(record.audit.at(-1).what).toMatch(/^Work item closed with 1 notice not recorded as filed: EU GDPR/);

    // The hourly job still reminds on the closed work item, once.
    jira.status = "done";
    jira.comments = [];
    await onSchedule();
    expect(jira.comments).toHaveLength(1);
    expect(jira.comments[0].text).toContain("is OVERDUE");
    expect(jira.comments[0].text).toContain("This work item is closed, but the notice is not recorded as filed.");
    await onSchedule();
    expect(jira.comments).toHaveLength(1);

    // Reopened: the note is forgotten, so closing it again later is noticed again.
    await onIssueEvent({ eventType: "avi:jira:updated:issue", issue: { id: "9", fields: { status: { statusCategory: { key: "indeterminate" } } } } });
    expect(kv.get("incident:9").closedNotice).toBeUndefined();
  });

  it("asks Jira for the status only when the event has none and a notice is still open", async () => {
    await handler.saveIncident({ payload: { personalData: false, systemIds: [], ...berlin(hoursAgo(5)) }, context: panel("10") });
    jira.calls = [];
    await onIssueEvent({ eventType: "avi:jira:updated:issue", issue: { id: "10" } });
    expect(jira.calls.filter((c) => c.includes("fields=status"))).toHaveLength(0);
    await handler.saveIncident({ payload: { personalData: true, systemIds: ["crm"], ...berlin(hoursAgo(5)) }, context: panel("11") });
    jira.calls = [];
    jira.status = "done";
    jira.comments = [];
    await onIssueEvent({ eventType: "avi:jira:updated:issue", issue: { id: "11" } });
    expect(jira.calls.filter((c) => c.includes("fields=status"))).toHaveLength(1);
    expect(jira.comments).toHaveLength(1);
  });
});
