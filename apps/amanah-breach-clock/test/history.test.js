import { describe, expect, it } from "vitest";
import { GENESIS, chained, entryHash, verifyHistory } from "../src/history.js";
import { withAudit } from "../src/readiness.js";

const build = (n) => {
  let rec = { audit: [] };
  for (let i = 0; i < n; i += 1) rec = withAudit(rec, `acc-${i}`, `step ${i}`, new Date(Date.UTC(2026, 11, 5, i)));
  return rec.audit;
};

describe("tamper-evident history", () => {
  it("chains every entry from the genesis hash", () => {
    const audit = build(3);
    expect(audit[0].prev).toBe(GENESIS);
    expect(audit[1].prev).toBe(audit[0].hash);
    expect(audit[2].hash).toBe(entryHash(audit[1].hash, audit[2]));
    expect(verifyHistory(audit)).toMatchObject({ ok: true, chained: 3, unchained: 0, head: audit[2].hash });
  });
  it("detects an edited, removed or reordered entry", () => {
    const audit = build(4);
    expect(verifyHistory(audit.map((e, i) => (i === 1 ? { ...e, what: "forged" } : e)))).toMatchObject({ ok: false, brokenAt: 1 });
    expect(verifyHistory([audit[0], audit[2], audit[3]])).toMatchObject({ ok: false, brokenAt: 1 });
    expect(verifyHistory([audit[0], audit[2], audit[1], audit[3]])).toMatchObject({ ok: false, brokenAt: 1 });
    expect(verifyHistory(audit.map((e, i) => (i === 3 ? { ...e, at: "2026-12-04T00:00:00.000Z" } : e)))).toMatchObject({ ok: false, brokenAt: 3 });
  });
  it("erasing a closed account's ID (personal data reporting) does not break the chain", () => {
    const audit = build(3).map((e) => ({ ...e, by: null }));
    expect(verifyHistory(audit).ok).toBe(true);
  });
  it("a history trimmed to its newest entries stays checkable", () => {
    const audit = build(5).slice(2);
    expect(verifyHistory(audit)).toMatchObject({ ok: true, chained: 3 });
  });
  it("entries written before chaining are counted, then the chain continues from them", () => {
    const old = [{ at: "2026-12-01T00:00:00.000Z", by: null, what: "Clock started in the panel" }];
    const next = withAudit({ audit: old }, "a", "Filed");
    expect(next.audit[1].prev).toBe(entryHash(GENESIS, old[0]));
    expect(verifyHistory(next.audit)).toMatchObject({ ok: true, chained: 1, unchained: 1 });
  });
  it("chained() does not change the entry's own fields", () => {
    const e = chained([], { at: "2026-12-05T00:00:00.000Z", by: null, what: "x" });
    expect(e).toMatchObject({ at: "2026-12-05T00:00:00.000Z", by: null, what: "x", prev: GENESIS });
  });
});
