/**
 * Response team from Atlassian's Teamwork Graph.
 *
 * Each Data Map system can name an owner (a person). When an incident touches that system, the
 * Teamwork Graph tells us which teams the owner is in and who else is in them, so the people who
 * know the system are found in the first hour and not by asking around. Technical facts go to the
 * system's owner; legal and communication facts stay with the privacy lead.
 *
 * The graph is read with Atlassian's curated queries (atlassianUserInTeams, atlassianTeamMembers),
 * always as the signed-in user, so every answer is limited to what that person may see. Nothing is
 * written to the graph. When the graph has no answer (no team yet, scopes not granted, an
 * automation with no user) everything else in Breach Clock works as before.
 *
 * Pure helpers are tested in test/teams.test.js; the two graph calls are injected there.
 */
import api from "@forge/api";

/** Facts about the system and what happened to it. The rest are legal or communication facts. */
export const TECHNICAL_FACTS = new Set([
  "what_happened", "people_affected", "data_affected", "when_happened", "measures", "prevention",
  "causes", "documents",
]);

const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const MAX_OWNERS = 5; // each owner costs up to 1 + MAX_TEAMS graph calls
const MAX_TEAMS = 3;
const MAX_MEMBERS = 25; // the curated queries return at most 25 rows a page

// Teamwork Graph requires operation names of the form company_operation.
const USER_TEAMS = `query breachClock_userTeams($userId: ID!) {
  atlassianUserInTeams(userId: $userId, first: 25) {
    edges { node { __typename ... on AtlassianTeam { id displayName profileUrl } } }
  }
}`;
const TEAM_MEMBERS = `query breachClock_teamMembers($teamAri: ID!) {
  atlassianTeamMembers(teamAri: $teamAri, first: 25) {
    edges { node { __typename ... on AtlassianUser { accountId name } } }
  }
}`;

export function userAri(accountId) {
  return `ari:cloud:identity::user/${accountId}`;
}

/**
 * Owners of the affected systems, in Data Map order, each once:
 * [{ accountId, systems: [system names] }].
 */
export function affectedOwners(settings, incident) {
  const chosen = new Set(incident?.systemIds || []);
  const byOwner = new Map();
  for (const sys of settings?.systems || []) {
    if (!chosen.has(sys.id) || !sys.owner) continue;
    if (!byOwner.has(sys.owner)) byOwner.set(sys.owner, { accountId: sys.owner, systems: [] });
    byOwner.get(sys.owner).systems.push(sys.name);
  }
  return [...byOwner.values()];
}

/**
 * Who a fact task goes to: the owner of the first affected system for technical facts, else the
 * privacy lead, else the person asking. Returns { assignee, via: "system-owner" | "privacy-lead"
 * | "asker" | null, system }.
 */
export function factAssignee(itemKey, settings, incident, by = null) {
  if (TECHNICAL_FACTS.has(itemKey)) {
    const owner = affectedOwners(settings, incident)[0];
    if (owner) return { assignee: owner.accountId, via: "system-owner", system: owner.systems[0] };
  }
  if (settings?.factOwner) return { assignee: settings.factOwner, via: "privacy-lead", system: null };
  return { assignee: by || null, via: by ? "asker" : null, system: null };
}

/** Rows of one node type from a curated query's connection, or [] when there are none. */
export function nodesOf(body, field, typename) {
  const edges = body?.data?.[field]?.edges;
  if (!Array.isArray(edges)) return [];
  return edges.map((e) => e?.node).filter((n) => n && n.__typename === typename);
}

/** The first error message in a Teamwork Graph answer, or null. */
export function graphError(body) {
  const first = Array.isArray(body?.errors) ? body.errors[0] : null;
  return first ? String(first.message || first.extensions?.code || "Teamwork Graph returned an error").slice(0, 200) : null;
}

/**
 * Rows of one type from an answer. The graph can answer with rows and an error together (for
 * example when one team member is an app account it will not return as a person): the rows that
 * did come back are used, and only an answer with no rows at all for the field is an error.
 */
export function rowsOrThrow(body, field, typename) {
  const error = graphError(body);
  if (error && body?.data?.[field] == null) throw new Error(error);
  return nodesOf(body, field, typename);
}

async function ask(query, variables) {
  const res = await api.asUser().requestTeamworkGraph(query, variables);
  if (!res.ok) throw new Error(`Teamwork Graph answered ${res.status}`);
  return res.json();
}

/** The two graph calls, as the signed-in user. Replaced by fakes in the tests. */
export const graph = {
  async teamsOf(accountId) {
    const body = await ask(USER_TEAMS, { userId: userAri(accountId) });
    return rowsOrThrow(body, "atlassianUserInTeams", "AtlassianTeam")
      .map((t) => ({ id: String(t.id), name: String(t.displayName || "Unnamed team"), url: t.profileUrl || null }));
  },
  async membersOf(teamId) {
    const body = await ask(TEAM_MEMBERS, { teamAri: teamId });
    return rowsOrThrow(body, "atlassianTeamMembers", "AtlassianUser")
      .filter((u) => ACCOUNT_ID.test(String(u.accountId || "")))
      .map((u) => ({ accountId: String(u.accountId), name: String(u.name || "") }));
  },
};

/**
 * The response team for an incident, read from the Teamwork Graph as the signed-in user:
 * { available, reason, owners: [{ accountId, systems, teams: [{ id, name, url, members }] }] }.
 * `available: false` with a plain reason when no owner is set or the graph cannot be read.
 */
export async function responseTeam(settings, incident, io = graph) {
  const owners = affectedOwners(settings, incident);
  if (owners.length === 0) {
    return { available: false, owners: [],
      reason: (incident?.systemIds || []).length === 0
        ? "No affected system is recorded yet."
        : "No affected system has an owner. Set one in the Breach Clock settings (Data Map)." };
  }
  let out;
  try {
    // Owners in parallel, and each owner's teams in parallel: a handful of calls, well inside
    // the time a resolver has.
    out = await Promise.all(owners.slice(0, MAX_OWNERS).map(async (owner) => {
      const teams = (await io.teamsOf(owner.accountId)).slice(0, MAX_TEAMS);
      const withMembers = await Promise.all(teams.map(async (team) => {
        // A team whose members cannot be read is still shown, with its owner as the known member.
        try {
          return { ...team, members: (await io.membersOf(team.id)).slice(0, MAX_MEMBERS), membersKnown: true };
        } catch {
          return { ...team, members: [{ accountId: owner.accountId, name: "" }], membersKnown: false };
        }
      }));
      return { ...owner, teams: withMembers };
    }));
  } catch (e) {
    return { available: false, owners: owners.map((o) => ({ ...o, teams: [] })),
      reason: `The Teamwork Graph could not be read (${String(e?.message || e).slice(0, 160)}). Fact tasks still go to the system owner.` };
  }
  return { available: true, reason: owners.length > MAX_OWNERS ? `Showing the first ${MAX_OWNERS} of ${owners.length} system owners.` : null, owners: out };
}

/** Everyone to call in, each once, owners first: [accountId]. */
export function peopleToCall(team) {
  const seen = new Set();
  for (const owner of team?.owners || []) {
    seen.add(owner.accountId);
    for (const t of owner.teams || []) for (const m of t.members || []) seen.add(m.accountId);
  }
  return [...seen];
}

/**
 * The Jira comment (ADF) that calls the response team in: it mentions each person, names the
 * soonest deadline and says where the list came from. `soonest` is { law, recipient, dueText }.
 */
/** The most people one call-in comment mentions. */
export const MAX_CALL = 30;

/**
 * Who a call-in would mention: every owner and team member once, however many teams they share,
 * without the person calling, at most MAX_CALL.
 */
export function callList(team, by = null) {
  return peopleToCall(team).filter((id) => id !== by).slice(0, MAX_CALL);
}

export function callInComment(team, soonest, by = null) {
  const people = callList(team, by);
  const mentions = people.flatMap((id, i) => [
    ...(i ? [{ type: "text", text: " " }] : []),
    { type: "mention", attrs: { id } },
  ]);
  const teams = [...new Set((team?.owners || []).flatMap((o) => (o.teams || []).map((t) => t.name)))];
  const systems = [...new Set((team?.owners || []).flatMap((o) => o.systems))];
  const lines = [
    [{ type: "text", text: "Breach Clock: you are called in to this incident because it affects " },
      { type: "text", text: systems.join(", ") || "a system you own", marks: [{ type: "strong" }] },
      { type: "text", text: teams.length ? ` (${teams.length === 1 ? "team" : "teams"}: ${teams.join(", ")}, from the Teamwork Graph).` : "." }],
    soonest
      ? [{ type: "text", text: `Soonest deadline: ${soonest.law}, ${soonest.recipient}, due ${soonest.dueText}.` }]
      : [{ type: "text", text: "No fixed deadline is running yet." }],
    [{ type: "text", text: "Open the Breach Clock panel on this work item for the laws, the clocks and the facts still missing." }],
  ];
  return { people, body: { type: "doc", version: 1, content: [
    ...(mentions.length ? [{ type: "paragraph", content: mentions }] : []),
    ...lines.map((content) => ({ type: "paragraph", content })),
  ] } };
}
