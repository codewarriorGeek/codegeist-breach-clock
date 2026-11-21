import { describe, expect, it } from "vitest";
import fixtures from "../fixtures/regions.json" with { type: "json" };
import {
  COUNTRY_NAMES, EEA_MEMBERS, EU_MEMBERS, LOCAL, UNKNOWN_LOCATION, countryName, describe as describeRegion,
  expand, isKnownRegion, lookup, regionCountry, regionsIn,
} from "../src/index.js";
import { golden, type Fixture } from "./golden.js";
import { pySorted } from "../src/py.js";

const cases = fixtures.cases as Fixture[];

describe("regions (golden, from regions.py)", () => {
  it("constants match", () => {
    expect(UNKNOWN_LOCATION).toBe(fixtures.constants.UNKNOWN);
    expect(LOCAL).toBe(fixtures.constants.LOCAL);
    expect(pySorted(EU_MEMBERS)).toStrictEqual(fixtures.constants.EU_MEMBERS);
    expect(pySorted(EEA_MEMBERS)).toStrictEqual(fixtures.constants.EEA_MEMBERS);
    expect({ ...COUNTRY_NAMES }).toStrictEqual(fixtures.constants.COUNTRY_NAMES);
  });
  golden(cases, "lookup", lookup);
  golden(cases, "region_country", regionCountry);
  golden(cases, "is_known_region", isKnownRegion);
  golden(cases, "describe", describeRegion);
  golden(cases, "country_name", countryName);
  golden(cases, "expand", (c: string) => pySorted(expand(c)));
  golden(cases, "regions_in", (cs: string[], p: string | null) => regionsIn(cs, p));
});
