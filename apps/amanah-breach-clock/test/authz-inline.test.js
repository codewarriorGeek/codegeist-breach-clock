/**
 * Every resolver asks Jira for the caller's own permission in its own body, before anything
 * else. The request is not hidden in a shared helper, because Atlassian's Forge security scanner
 * follows a shared helper only for the first resolver that calls it (see the note in index.js).
 * This test reads the source, so a resolver added without the check fails here.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

/** [{ name, body }] for every resolver.define("name", async (...) => { body }) in the source. */
function resolvers() {
  const out = [];
  const start = /resolver\.define\("([A-Za-z]+)", async \(([^)]*)\) => \{\n/g;
  let m;
  while ((m = start.exec(source))) {
    const end = source.indexOf("\n});", m.index);
    out.push({ name: m[1], body: source.slice(m.index + m[0].length, end) });
  }
  return out;
}

const ADMIN = "const perm = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, ACCEPT_JSON);";
const ISSUE = /^const perm = await api\.asUser\(\)\.requestJira\(route`\/rest\/api\/3\/mypermissions\?issueId=\$\{issue\.id\}&permissions=(EDIT_ISSUES|BROWSE_PROJECTS)`, ACCEPT_JSON\);$/;

describe("authorisation is written out in every resolver", () => {
  const all = resolvers();

  it("finds every resolver in the source", () => {
    expect(all.length).toBe((source.match(/resolver\.define\(/g) || []).length);
    expect(all.length).toBeGreaterThanOrEqual(17);
  });

  for (const { name, body } of all) {
    it(`${name} checks the caller's permission first`, () => {
      const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
      if (lines[0] === ADMIN) {
        expect(lines[1]).toBe("await adminOnly(context, perm);");
        return;
      }
      expect(lines[0]).toBe("const issue = issueFrom(context);");
      const m = ISSUE.exec(lines[1]);
      expect(m, `${name}: second line must be the permission request`).not.toBeNull();
      expect(lines[2]).toBe(m[1] === "EDIT_ISSUES" ? "await editorOnly(perm);" : "await viewerOnly(perm);");
    });
  }

  it("only the two read resolvers are open to people who can see but not edit the issue", () => {
    const viewers = all.filter((r) => r.body.includes("permissions=BROWSE_PROJECTS")).map((r) => r.name);
    expect(viewers).toEqual(["getIncident", "getResponseTeam"]);
  });

  it("no app-level Jira call is made as the app from a resolver body", () => {
    for (const { name, body } of all) expect(body.includes("asApp()"), name).toBe(false);
  });
});
