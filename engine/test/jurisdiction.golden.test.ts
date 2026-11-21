import { describe } from "vitest";
import fixtures from "../fixtures/jurisdiction.json" with { type: "json" };
import {
  assess, inForceStatus, inTerritory, marketMatches, normaliseConfig, packById, remediation,
  resolve, summaryLine, worst, type Deployment, type Destination, type EngineConfig,
} from "../src/index.js";
import { golden, plain, type Fixture } from "./golden.js";
import { expect, it } from "vitest";

const cases = fixtures as Fixture[];

describe("jurisdiction (golden, from jurisdiction.py)", () => {
  golden(cases, "in_territory", (c: string, id: string) => inTerritory(c, packById(id)));
  golden(cases, "assess", (c: string, id: string) => assess(c, packById(id)));
  golden(cases, "_market_matches", (c: string, id: string) => marketMatches(c, packById(id)));
  golden(cases, "in_force_status", (id: string, today: string) => inForceStatus(packById(id), today));
  golden(cases, "worst", (s: string[]) => worst(s));
  golden(cases, "remediation", (dest: Destination, blocking: string[], home: string[]) =>
    remediation(dest, blocking.map(packById), home));
  golden(cases, "normalise", (cfg: EngineConfig) => normaliseConfig(cfg));

  const resolveCases = cases.filter((c) => c.fn === "resolve");
  it.each(resolveCases.map((c, i) => [i, c] as const))("resolve #%i", (_i, c) => {
    const [cfg, deps, dests, src, today] = c.args as [EngineConfig, Deployment[], Destination[],
      string | null, string];
    const mutated = JSON.parse(JSON.stringify(dests)) as Destination[];
    const section = resolve(cfg, deps, mutated, { configSource: src, today });
    // Python lists a LOCAL deployment as a transfer; the port skips it (see README).
    const expected = JSON.parse(JSON.stringify(c.out)) as { deployment_transfers: { country: string }[] };
    expected.deployment_transfers = expected.deployment_transfers.filter((t) => t.country !== "LOCAL");
    expect(plain(section)).toStrictEqual(expected);
    expect(plain(summaryLine(section))).toStrictEqual(c.summary);
    expect(plain(mutated)).toStrictEqual(c.destinations_after);
  });
  it("normalise errors are ConfigError", () => {
    expect(() => normaliseConfig({ markets: ["Saudi"] })).toThrow(/not an ISO 3166 country code/);
    try { normaliseConfig({ markets: ["Saudi"] }); } catch (e) { expect((e as Error).name).toBe("ConfigError"); }
  });
});
