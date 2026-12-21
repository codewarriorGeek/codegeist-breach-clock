/**
 * Closing the work item does not silence a deadline (security finding M4): reminders and lists
 * are keyed on fixed deadlines not recorded as filed, not on the work item's status.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const kv = new Map();
const jira = { open: [], closed: [], failClosed: false, searches: [], settingsCopy: null };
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
  const request = async (path, opts = {}) => {
    if (String(path).includes("/search/jql")) {
      const { jql } = JSON.parse(opts.body);
      jira.searches.push(jql);
      const closed = /statusCategory = Done/.test(jql);
      if (closed && jira.failClosed) return { status: 400, ok: false, json: async () => ({}), text: async () => "" };
      return { status: 200, ok: true, json: async () => ({ issues: closed ? jira.closed : jira.open }), text: async () => "" };
    }
    // The settings copy in Jira, which an installation without its own storage reads.
    if (String(path).includes("/app/properties/") && jira.settingsCopy) {
      return { status: 200, ok: true, json: async () => ({ value: JSON.stringify(jira.settingsCopy) }), text: async () => "" };
    }
    return { status: 200, ok: true, json: async () => ({}), text: async () => "" };
  };
  const route = (strings, ...values) => strings.reduce((a, s, i) => a + s + (i < values.length ? encodeURIComponent(values[i]) : ""), "");
  return { default: { asApp: () => ({ requestJira: request }), asUser: () => ({ requestJira: request }) }, route };
});

const { listBreachClocks } = await import("../src/agent.js");
const { DEMO_SETTINGS, assessIncident, boardText, normaliseSettings, unfiledFixed } = await import("../src/core.js");
const { verifyHistory } = await import("../src/history.js");
const { buildRegister, registerRow } = await import("../src/register.js");
const store = await import("../src/store.js");
const { closedCheck, runReminders } = await import("../src/watch.js");

const NOW = new Date("2026-12-20T12:00:00Z");
const SETTINGS = normaliseSettings({ ...DEMO_SETTINGS, regimes: [] });
// Aware 80 hours before NOW: the 72-hour notices are overdue.
const overdue = { personalData: true, awareAt: "2026-12-17T04:00:00.000Z", startedAt: "2026-12-17T04:00:00.000Z",
  systemIds: ["support-transcripts"], confirmed: true, auto: false, lawsSeen: ["EU GDPR", "Saudi PDPL", "UAE PDPL"] };
const allFiled = (incident) => ({ ...incident, done: Object.fromEntries(assessIncident(SETTINGS, incident, NOW).clocks
  .map((c) => [`${c.packId}:${c.audience}`, { by: "p", at: "2026-12-18T10:00:00.000Z" }])) });

function fakeIO(records, status = {}) {
  const db = new Map(Object.entries(records));
  const comments = [];
  const statusReads = [];
  return {
    db, comments, statusReads,
    settings: SETTINGS, now: NOW,
    listIncidents: async () => [...db].map(([issueId, incident]) => ({ issueId, incident })),
    getIncident: async (id) => { const r = db.get(id); return r && !r.reset ? r : null; },
    putIncident: async (id, record) => { db.set(id, record); return record; },
    getRaw: async (id) => db.get(id),
    setRaw: async (id, record) => { db.set(id, record); },
    postComment: async (id, text) => { comments.push({ id, text }); return true; },
    statusCategory: async (id) => { statusReads.push(id); return id in status ? status[id] : "new"; },
  };
}

beforeEach(() => { kv.clear(); jira.open = []; jira.closed = []; jira.failClosed = false; jira.searches = []; jira.settingsCopy = null; });

describe("the hourly job on a closed work item", () => {
  it("still posts the reminders that are due, and says once that it was closed with notices not filed", async () => {
    const io = fakeIO({ 10: overdue }, { 10: "done" });
    const open = unfiledFixed(assessIncident(SETTINGS, overdue, NOW));
    expect(open.length).toBeGreaterThan(0);
    const first = await runReminders(io);
    expect(first).toMatchObject({ checked: 1, posted: open.length, closedNotices: 1, unreadable: 0 });
    const closedNotes = io.comments.filter((c) => c.text.includes("was closed with"));
    expect(closedNotes).toHaveLength(1);
    expect(closedNotes[0].text).toContain(`closed with ${open.length} notices not recorded as filed`);
    expect(closedNotes[0].text).toContain("(OVERDUE)");
    const reminders = io.comments.filter((c) => c.text.includes("is OVERDUE"));
    expect(reminders).toHaveLength(open.length);
    expect(reminders.every((c) => c.text.includes("This work item is closed, but the notice is not recorded as filed."))).toBe(true);

    const record = io.db.get("10");
    expect(record.closedNotice).toEqual({ at: NOW.toISOString(), count: open.length });
    expect(record.audit.at(-1).what).toMatch(new RegExp(`^Work item closed with ${open.length} notices not recorded as filed: `));
    expect(verifyHistory(record.audit).complete).toBe(true);
    expect(record.reminded.length).toBeGreaterThanOrEqual(open.length);

    // The next hour: nothing is repeated, neither the reminders nor the "closed" note.
    const second = await runReminders(io);
    expect(second).toMatchObject({ posted: 0, closedNotices: 0 });
    expect(io.comments).toHaveLength(open.length + 1);
  });

  it("notices a work item closed after its last reminder was already posted", async () => {
    const reminded = assessIncident(SETTINGS, overdue, NOW).clocks.filter((c) => c.deadlineUtc)
      .flatMap((c) => ["due-24h", "due-6h", "overdue"].map((s) => `${c.packId}:${c.audience}:${s}`));
    const io = fakeIO({ 11: { ...overdue, reminded } }, { 11: "done" });
    const r = await runReminders(io);
    expect(r).toMatchObject({ posted: 0, closedNotices: 1 });
    expect(io.comments).toHaveLength(1);
    expect(io.db.get("11").closedNotice.count).toBeGreaterThan(0);
  });

  it("says nothing about a closed work item whose notices are all filed, and does not read its status", async () => {
    const io = fakeIO({ 12: allFiled(overdue) }, { 12: "done" });
    const r = await runReminders(io);
    expect(r).toMatchObject({ checked: 1, posted: 0, closedNotices: 0 });
    expect(io.comments).toHaveLength(0);
    expect(io.statusReads).toEqual([]);
  });

  it("counts work items it cannot read, keeps their records and goes on with the others", async () => {
    const io = fakeIO({ 13: overdue, 14: overdue, 15: overdue }, { 13: null, 14: null });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await runReminders(io);
    expect(r.unreadable).toBe(2);
    expect(r.checked).toBe(3);
    expect(r.posted).toBeGreaterThan(0);
    expect(io.db.has("13") && io.db.has("14")).toBe(true);
    expect(io.comments.every((c) => c.id === "15")).toBe(true);
    expect(warn.mock.calls.filter((c) => /2 work item\(s\) could not be read/.test(c[0]))).toHaveLength(1);
    warn.mockRestore();
  });
});

describe("the note on a closed work item", () => {
  it("is written once, and again only after the work item was reopened", async () => {
    const io = fakeIO({ 20: overdue });
    expect(await closedCheck(io, "20", io.db.get("20"), { settings: SETTINGS, category: "indeterminate", now: NOW })).toBeNull();
    expect(await closedCheck(io, "20", io.db.get("20"), { settings: SETTINGS, category: "done", now: NOW })).toBe("noticed");
    expect(await closedCheck(io, "20", io.db.get("20"), { settings: SETTINGS, category: "done", now: NOW })).toBeNull();
    expect(io.comments).toHaveLength(1);
    expect(await closedCheck(io, "20", io.db.get("20"), { settings: SETTINGS, category: "new", now: NOW })).toBe("cleared");
    expect(io.db.get("20").closedNotice).toBeUndefined();
    expect(await closedCheck(io, "20", io.db.get("20"), { settings: SETTINGS, category: "done", now: NOW })).toBe("noticed");
    expect(io.comments).toHaveLength(2);
  });

  it("is not written when the comment could not be posted, so it is tried again", async () => {
    const io = fakeIO({ 21: overdue });
    io.postComment = async () => false;
    expect(await closedCheck(io, "21", io.db.get("21"), { settings: SETTINGS, category: "done", now: NOW })).toBeNull();
    expect(io.db.get("21").closedNotice).toBeUndefined();
    expect(io.db.get("21").audit).toBeUndefined();
  });
});

describe("the list of breach clocks", () => {
  const issue = (id, key) => ({ id, key, fields: { summary: `Incident ${key}`, status: { name: "x" } } });

  it("keeps a closed work item with an unfiled deadline, marked as closed, and drops a closed one that is fully filed", async () => {
    kv.set("settings", SETTINGS);
    kv.set("incident:1", overdue);
    kv.set("incident:2", overdue);
    kv.set("incident:3", allFiled(overdue));
    kv.set("incident:4", { reset: true, audit: [] });
    jira.open = [issue("1", "PRIV-1")];
    jira.closed = [issue("2", "PRIV-2"), issue("3", "PRIV-3"), issue("4", "PRIV-4")];
    const text = await listBreachClocks();
    expect(text).toContain("PRIV-1");
    expect(text).toMatch(/PRIV-2 title "Incident PRIV-2" \[work item CLOSED, notice not recorded as filed\]/);
    expect(text).not.toMatch(/PRIV-1[^\n]*CLOSED/);
    expect(text).not.toContain("PRIV-3");
    expect(text).not.toContain("PRIV-4");
    expect(jira.searches).toHaveLength(2);
    expect(jira.searches.every((q) => q.includes('issue.property[breach-clock].active = "yes"'))).toBe(true);
  });

  it("still lists the open ones when the search for closed work items fails", async () => {
    kv.set("settings", SETTINGS);
    kv.set("incident:1", overdue);
    jira.open = [issue("1", "PRIV-1")];
    jira.failClosed = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await listBreachClocks()).toContain("PRIV-1");
    warn.mockRestore();
  });

  it("does the same from the copies on the issues, where this installation holds no records", async () => {
    const copy = (incident) => ({ "breach-clock": store.incidentCopy(incident) });
    jira.settingsCopy = SETTINGS;
    jira.open = [{ ...issue("1", "PRIV-1"), properties: copy(overdue) }];
    jira.closed = [{ ...issue("2", "PRIV-2"), properties: copy(overdue) }, { ...issue("3", "PRIV-3"), properties: copy(allFiled(overdue)) }];
    const text = await listBreachClocks();
    expect(text).toContain("PRIV-1");
    expect(text).toMatch(/PRIV-2[^\n]*work item CLOSED/);
    expect(text).not.toContain("PRIV-3");
  });

  it("marks only closed rows in the board text", () => {
    const view = assessIncident(SETTINGS, overdue, NOW);
    const text = boardText([{ issue: { key: "A-1", summary: "open one" }, incident: overdue, view },
      { issue: { key: "A-2", summary: "closed one", closed: true }, incident: overdue, view }]);
    expect(text.split("\n").filter((l) => l.includes("CLOSED"))).toHaveLength(1);
  });
});

describe("the breach register", () => {
  it("does not show a closed work item with unfiled notices as finished", () => {
    const view = assessIncident(SETTINGS, overdue, NOW);
    const open = registerRow({ issue: { key: "PRIV-1", summary: "x" }, incident: overdue, view });
    const closed = registerRow({ issue: { key: "PRIV-2", summary: "x", closed: true }, incident: overdue, view });
    expect(open.outcome).toBe("A notice is overdue.");
    expect(closed.outcome).toMatch(/^A notice is overdue\. The work item is closed, but \d+ notices? (is|are) not recorded as filed\.$/);
    const filed = allFiled(overdue);
    const done = registerRow({ issue: { key: "PRIV-3", summary: "x", closed: true }, incident: filed, view: assessIncident(SETTINGS, filed, NOW) });
    expect(done.outcome).toBe("All notices filed.");
    expect(buildRegister({ rows: [closed], now: NOW }).body).toContain("The work item is closed, but");
  });
});
