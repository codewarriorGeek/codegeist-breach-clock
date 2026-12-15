/**
 * Runner for the pre-registered controls in controls.json. The expectations were committed
 * before this file existed (see git log). Each control is one test; CLAIMS.md reports N of N.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  DEMO_SETTINGS, assessIncident, autoIncident, hasIncidentLabel, normaliseSettings, zonedToUtc,
} from "../src/core.js";

// The demo company's privacy settings, without the reporting duties added on 15 Dec (DORA):
// these tests and the controls registered on 9 Dec are about the privacy laws.
const PRIVACY_DEMO = { ...DEMO_SETTINGS, regimes: [] };

const { controls } = JSON.parse(fs.readFileSync(new URL("./controls.json", import.meta.url)));
const NOW = new Date("2026-12-06T00:00:00Z");

function settingsOf(c) {
  return normaliseSettings(c.settings === "DEMO" ? PRIVACY_DEMO : c.settings);
}

function view(c) {
  const settings = settingsOf(c);
  const awareAt = zonedToUtc(c.incident.aware[0], c.incident.aware[1], settings.timeZone).toISOString();
  return assessIncident(settings, { ...c.incident, awareAt }, NOW);
}

describe("pre-registered controls", () => {
  for (const c of controls) {
    it(`${c.id}: ${c.story}`, () => {
      const e = c.expect;
      if (e.settingsError) {
        expect(() => normaliseSettings(c.settings)).toThrow(new RegExp(e.settingsError));
        return;
      }
      if (c.createdAt) {
        expect(autoIncident(c.createdAt, new Date(c.now)).awareAt).toBe(e.awareAt);
        return;
      }
      if (c.labels) {
        const settings = settingsOf({ settings: c.settings || "DEMO" });
        expect(hasIncidentLabel(c.labels, settings)).toBe(e.autoStart);
        if (!e.autoStart) return;
        const inc = autoIncident("2026-12-05T00:10:00Z", NOW);
        expect(inc.personalData).toBe(e.personalData);
        const v = assessIncident(settings, inc, NOW);
        expect(v.laws.map((l) => l.id).sort()).toEqual(e.laws);
        return;
      }
      const v = view(c);
      if ("clocks" in e) {
        expect(v.clocks.length).toBe(e.clocks);
        return;
      }
      expect(v.laws.map((l) => l.id).sort()).toEqual(e.laws);
      const fixed = v.clocks.filter((k) => k.deadlineUtc && k.audience === "regulator")
        .map((k) => [k.packId, k.hours, k.deadlineUtc]);
      expect(fixed).toEqual(e.fixed);
      for (const id of e.openEnded || []) {
        expect(v.clocks.some((k) => k.packId === id && !k.deadlineUtc)).toBe(true);
      }
      for (const id of e.notInScope || []) {
        expect(v.notInScope.map((l) => l.id)).toContain(id);
      }
      if (e.localLabelContains) {
        expect(v.clocks.find((k) => k.deadlineUtc).deadlineLocal).toContain(e.localLabelContains);
      }
    });
  }
});
