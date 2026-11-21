import { describe, expect, it } from "vitest";
import fixtures from "../fixtures/packs.json" with { type: "json" };
import {
  DISCLAIMER, loadPacks, packById, packsForIdentifier, packsForSensitive, type Pack,
} from "../src/index.js";
import { golden, type Fixture } from "./golden.js";

const cases = fixtures as Fixture[];
const ids = (packs: Pack[]): string[] => packs.map((p) => p.id);
const STATUSES = new Set(["allowed", "needs-mechanism", "restricted", "unknown"]);

function* claims(node: unknown, path = ""): Generator<[string, Record<string, unknown>]> {
  if (Array.isArray(node)) {
    for (const [i, v] of node.entries()) yield* claims(v, `${path}[${i}]`);
  } else if (node && typeof node === "object") {
    const obj = node as Record<string, unknown>;
    if ("verified" in obj) yield [path, obj];
    for (const [k, v] of Object.entries(obj)) yield* claims(v, `${path}.${k}`);
  }
}

describe("packs (golden, from jurisdictions/__init__.py)", () => {
  golden(cases, "load_packs_ids", () => ids([...loadPacks()]));
  golden(cases, "packs_for_identifier", (k: string, c: string | null) => ids(packsForIdentifier(k, c)));
  golden(cases, "packs_for_sensitive", (c: string) => ids(packsForSensitive(c, loadPacks())));
  golden(cases, "pack_by_id", (id: string) => packById(id).id);
});

describe("pack data (ported from Amanah tests/test_jurisdiction.py)", () => {
  it("disclaimer text is unchanged", () => {
    expect(DISCLAIMER).toBe("Engineering aid, not legal advice. Packs summarise official "
      + "sources; confirm obligations with qualified counsel.");
  });
  it.each(loadPacks().map((p) => [p.id, p] as const))("%s: shape, sources and verified flags", (_id, pack) => {
    expect(String(pack.disclaimer)).toContain("not legal advice");
    for (const key of ["name", "short_name", "jurisdiction", "territory", "triggers", "regulator",
      "breach_notification", "cross_border", "sensitive_data", "sources"]) {
      expect(pack[key], key).toBeTruthy();
    }
    expect(STATUSES.has(String(pack.cross_border?.default_status))).toBe(true);
    for (const s of pack.sources ?? []) expect(s.url.startsWith("https://")).toBe(true);
    for (const [path, claim] of claims(pack)) {
      expect(typeof claim.verified, path).toBe("boolean");
      if (claim.verified) expect(String(claim.source).startsWith("https://"), path).toBe(true);
      else expect(claim.note, `${path} is unverified without a note`).toBeTruthy();
    }
  });
  it("packs are frozen", () => {
    expect(Object.isFrozen(loadPacks()[0])).toBe(true);
    expect(Object.isFrozen(loadPacks()[0]?.territory)).toBe(true);
  });
});
