import { describe, expect, it, vi } from "vitest";

vi.mock("@forge/api", () => ({ default: { asUser: () => ({ requestTeamworkGraph: async () => { throw new Error("not used in these tests"); } }) } }));

const { DEMO_SETTINGS, normaliseSettings } = await import("../src/core.js");
const { accountsIn, scrubAccounts } = await import("../src/privacy.js");
const {
  TECHNICAL_FACTS, MAX_CALL, affectedOwners, callInComment, callList, factAssignee, graphError, nodesOf, peopleToCall,
  responseTeam, rowsOrThrow, userAri,
} = await import("../src/teams.js");

const settings = normaliseSettings({ ...DEMO_SETTINGS, factOwner: "lead-1",
  systems: DEMO_SETTINGS.systems.map((s) => (s.id === "core-banking" ? { ...s, owner: "omar-1" }
    : s.id === "crm" ? { ...s, owner: "sara-1" } : s)) });
const incident = { personalData: true, systemIds: ["crm", "core-banking"], awareAt: "2026-12-20T10:00:00.000Z" };

const io = {
  teamsOf: async (id) => (id === "omar-1" ? [{ id: "ari:cloud:identity::team/t1", name: "Payments Platform", url: "https://x/t1" }] : []),
  membersOf: async () => [{ accountId: "omar-1", name: "Omar" }, { accountId: "noura-1", name: "Noura" }],
};

describe("system owners in the settings", () => {
  it("keeps a valid owner and drops an invalid one", () => {
    const s = normaliseSettings({ ...DEMO_SETTINGS, systems: [
      { name: "A", region: "eu-central-1", owner: "557058:abc-def" },
      { name: "B", region: "eu-central-1", owner: "not an id!" },
      { name: "C", region: "eu-central-1" },
    ] });
    expect(s.systems.map((x) => x.owner)).toEqual(["557058:abc-def", undefined, undefined]);
  });

  it("reports owners as stored account IDs and erases a closed one", () => {
    expect([...accountsIn(settings, "2026-12-20T00:00:00.000Z").keys()].sort()).toEqual(["lead-1", "omar-1", "sara-1"]);
    const { value } = scrubAccounts(settings, new Set(["omar-1"]));
    expect(value.systems.find((x) => x.id === "core-banking").owner).toBeNull();
    expect(value.systems.find((x) => x.id === "crm").owner).toBe("sara-1");
  });
});

describe("who a fact task goes to", () => {
  it("lists owners of the affected systems only, in Data Map order, each once", () => {
    expect(affectedOwners(settings, incident)).toEqual([
      { accountId: "omar-1", systems: ["Core banking ledger"] },
      { accountId: "sara-1", systems: ["CRM"] },
    ]);
    expect(affectedOwners(settings, { systemIds: ["analytics"] })).toEqual([]);
  });

  it("sends technical facts to the system owner and the rest to the privacy lead", () => {
    expect(factAssignee("what_happened", settings, incident, "me")).toEqual({ assignee: "omar-1", via: "system-owner", system: "Core banking ledger" });
    expect(factAssignee("consequences", settings, incident, "me")).toEqual({ assignee: "lead-1", via: "privacy-lead", system: null });
    expect(TECHNICAL_FACTS.has("contact")).toBe(false);
  });

  it("falls back to the privacy lead, then the asker, when no owner is set", () => {
    const noOwner = { systemIds: ["analytics"] };
    expect(factAssignee("what_happened", settings, noOwner, "me").via).toBe("privacy-lead");
    expect(factAssignee("what_happened", { ...settings, factOwner: null }, noOwner, "me")).toEqual({ assignee: "me", via: "asker", system: null });
    expect(factAssignee("what_happened", { ...settings, factOwner: null }, noOwner)).toEqual({ assignee: null, via: null, system: null });
  });
});

describe("reading the Teamwork Graph", () => {
  it("builds the user ARI and reads rows of one type from a connection", () => {
    expect(userAri("abc")).toBe("ari:cloud:identity::user/abc");
    const body = { data: { atlassianUserInTeams: { edges: [
      { node: { __typename: "AtlassianTeam", id: "t1", displayName: "Payments" } },
      { node: { __typename: "SomethingElse", id: "x" } }, { node: null },
    ] } } };
    expect(nodesOf(body, "atlassianUserInTeams", "AtlassianTeam")).toEqual([{ __typename: "AtlassianTeam", id: "t1", displayName: "Payments" }]);
    expect(nodesOf({ data: { atlassianUserInTeams: null } }, "atlassianUserInTeams", "AtlassianTeam")).toEqual([]);
    expect(graphError({ errors: [{ message: "nope" }] })).toBe("nope");
    expect(graphError({ data: {} })).toBeNull();
  });

  it("uses the rows that came back when the graph also reports an error", () => {
    // Seen live on 20 Dec 2026: a team with an app account as a member answers with the people
    // it can return, a null row and an error.
    const partial = { errors: [{ message: "declared as a non null type" }], data: { atlassianTeamMembers: { edges: [
      { node: { __typename: "AtlassianUser", accountId: "omar-1", name: "Omar" } }, null,
    ] } } };
    expect(rowsOrThrow(partial, "atlassianTeamMembers", "AtlassianUser").map((u) => u.accountId)).toEqual(["omar-1"]);
    expect(() => rowsOrThrow({ errors: [{ message: "no access" }], data: { atlassianTeamMembers: null } }, "atlassianTeamMembers", "AtlassianUser")).toThrow("no access");
    expect(() => rowsOrThrow({ errors: [{ message: "no access" }] }, "atlassianTeamMembers", "AtlassianUser")).toThrow("no access");
  });

  it("keeps a team whose members cannot be read, with its owner", async () => {
    const team = await responseTeam(settings, incident, { teamsOf: io.teamsOf, membersOf: async () => { throw new Error("null row"); } });
    expect(team.available).toBe(true);
    expect(team.owners[0].teams[0]).toMatchObject({ name: "Payments Platform", membersKnown: false, members: [{ accountId: "omar-1", name: "" }] });
  });

  it("returns each owner with teams and members", async () => {
    const team = await responseTeam(settings, incident, io);
    expect(team.available).toBe(true);
    expect(team.owners.map((o) => [o.accountId, o.teams.map((t) => t.name)])).toEqual([["omar-1", ["Payments Platform"]], ["sara-1", []]]);
    expect(team.owners[0].teams[0].members.map((m) => m.accountId)).toEqual(["omar-1", "noura-1"]);
    expect(peopleToCall(team)).toEqual(["omar-1", "noura-1", "sara-1"]);
  });

  it("says why when no owner is set or no system is recorded", async () => {
    expect((await responseTeam(settings, { systemIds: ["analytics"] }, io)).reason).toMatch(/No affected system has an owner/);
    expect((await responseTeam(settings, { systemIds: [] }, io)).reason).toMatch(/No affected system is recorded/);
  });

  it("stays usable when the graph cannot be read", async () => {
    const team = await responseTeam(settings, incident, { teamsOf: async () => { throw new Error("403"); }, membersOf: async () => [] });
    expect(team.available).toBe(false);
    expect(team.owners.map((o) => o.accountId)).toEqual(["omar-1", "sara-1"]);
    expect(team.reason).toMatch(/could not be read \(403\)/);
  });
});

describe("calling the team in", () => {
  it("mentions everyone but the caller and names the soonest deadline", async () => {
    const team = await responseTeam(settings, incident, io);
    const { people, body } = callInComment(team, { law: "Saudi PDPL", recipient: "notice to the regulator", dueText: "23 Dec 2026, 13:00" }, "noura-1");
    expect(people).toEqual(["omar-1", "sara-1"]);
    const text = JSON.stringify(body);
    expect(body.content[0].content.filter((n) => n.type === "mention").map((n) => n.attrs.id)).toEqual(["omar-1", "sara-1"]);
    expect(text).toContain("Core banking ledger, CRM");
    expect(text).toContain("Payments Platform, from the Teamwork Graph");
    expect(text).toContain("Soonest deadline: Saudi PDPL, notice to the regulator, due 23 Dec 2026, 13:00.");
  });

  it("has nobody to mention when the caller is the only person", () => {
    const { people } = callInComment({ owners: [{ accountId: "me", systems: ["CRM"], teams: [] }] }, null, "me");
    expect(people).toEqual([]);
  });
});

describe("people shared by several teams", () => {
  const members = ["a", "b", "c", "me"].map((accountId) => ({ accountId, name: accountId }));
  const team = { owners: [{ accountId: "me", systems: ["CRM"],
    teams: ["Pulse", "Echo", "Atlas"].map((name) => ({ name, members })) }] };

  it("are counted and mentioned once, without the person calling", () => {
    expect(callList(team, "me")).toEqual(["a", "b", "c"]);
    const { people, body } = callInComment(team, null, "me");
    expect(people).toEqual(["a", "b", "c"]);
    expect(body.content[0].content.filter((n) => n.type === "mention")).toHaveLength(3);
    expect(JSON.stringify(body)).toContain("(teams: Pulse, Echo, Atlas, from the Teamwork Graph)");
  });

  it("never lists more people than one comment may mention", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ accountId: `u${i}`, name: `u${i}` }));
    expect(callList({ owners: [{ accountId: "me", systems: ["CRM"], teams: [{ name: "Big", members: many }] }] }, "me")).toHaveLength(MAX_CALL);
  });
});
