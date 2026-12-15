/**
 * Runner for the pre-registered reporting-duty controls in controls-regimes.json. The
 * expectations were committed before this file existed (see git log). CLAIMS.md reports N of N.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { assessIncident, normaliseSettings, zonedToUtc } from "../src/core.js";

const { controls } = JSON.parse(fs.readFileSync(new URL("./controls-regimes.json", import.meta.url)));
const NOW = new Date("2026-12-06T00:00:00Z");

describe("pre-registered reporting-duty controls", () => {
  for (const c of controls) {
    it(`${c.id}: ${c.story}`, () => {
      const e = c.expect;
      const raw = { markets: [], controllerCountry: null, systems: [], ...c.settings };
      if (e.settingsError) {
        expect(() => normaliseSettings(raw)).toThrow(new RegExp(e.settingsError));
        return;
      }
      const settings = normaliseSettings(raw);
      const local = ([d, t]) => zonedToUtc(d, t, settings.timeZone).toISOString();
      const regimes = { ...(c.incident.regimes || {}) };
      for (const [id, when] of Object.entries(c.incident.determined || {})) {
        regimes[id] = { ...(regimes[id] || {}), reportable: true, determinedAt: local(when) };
      }
      const incident = { personalData: c.incident.personalData, systemIds: [], awareAt: local(c.incident.aware),
        regimes, affected: c.incident.affected ?? null };
      const v = assessIncident(settings, incident, NOW);
      const regimeClocks = v.clocks.filter((k) => k.regimeId).map((k) => [k.packId, k.deadlineUtc]);
      if (e.regimeClocks) expect(regimeClocks).toEqual(e.regimeClocks);
      if (e.first) expect(regimeClocks[0]).toEqual(e.first);
      if ("privacyClocks" in e) expect(v.clocks.filter((k) => !k.regimeId).length).toBe(e.privacyClocks);
      if (e.assumed) expect(v.clocks.find((k) => k.regimeId).assumed).toBe(e.assumed);
    });
  }
});
