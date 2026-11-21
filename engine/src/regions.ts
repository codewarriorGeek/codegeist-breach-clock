/**
 * Cloud region to ISO 3166-1 country for GCP, AWS and Azure (data in regions.json).
 * Port of amanah_scan/regions.py.
 */

import regionsData from "./regions.json" with { type: "json" };
import { PY_DIGIT, PY_SPACE, PY_WORD, lookupTable, pyGet, pySorted, pyStrip } from "./py.js";

/** Location code for a destination or deployment whose country could not be determined. */
export const UNKNOWN = "UNKNOWN";
/** Location code for local or in-cluster destinations (never a cross-border transfer). */
export const LOCAL = "LOCAL";

/** The 27 EU member states. */
export const EU_MEMBERS: ReadonlySet<string> = new Set(
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE".split(" "),
);
/** EU members plus Iceland, Liechtenstein and Norway. */
export const EEA_MEMBERS: ReadonlySet<string> = new Set([...EU_MEMBERS, "IS", "LI", "NO"]);

/** A cloud provider covered by the region table. */
export type Provider = "gcp" | "aws" | "azure";
const PROVIDERS: readonly Provider[] = ["gcp", "aws", "azure"];

interface RegionEntry {
  country: string;
  city?: string | null;
  [key: string]: unknown;
}

/** Shape of regions.json. */
export interface RegionTable {
  sources: Record<string, string>;
  as_of: string;
  gcp: Record<string, RegionEntry>;
  aws: Record<string, RegionEntry>;
  azure: Record<string, RegionEntry>;
  gcp_multi: Record<string, string | null>;
  notes: string[];
}

const TABLE = regionsData as unknown as RegionTable;
const PROVIDER_TABLES: ReadonlyMap<Provider, ReadonlyMap<string, RegionEntry>> = new Map(
  PROVIDERS.map((p) => [p, lookupTable(TABLE[p] ?? {})]),
);
const MULTI = lookupTable(TABLE.gcp_multi ?? {});

/** The raw region table (sources, as_of date, notes and per-provider entries). */
export function regionTable(): RegionTable {
  return TABLE;
}

// Free-text locations people write in config ("llm_region: riyadh").
const WORDS = lookupTable<string>({
  sa: "SA", ksa: "SA", riyadh: "SA", dammam: "SA", jeddah: "SA",
  uae: "AE", dubai: "AE", abudhabi: "AE", doha: "QA", bahrain: "BH",
  frankfurt: "DE", london: "GB", mumbai: "IN", saopaulo: "BR",
});

/** Display names for the location codes the engine uses. */
export const COUNTRY_NAMES: Readonly<Record<string, string>> = Object.freeze({
  SA: "Saudi Arabia", AE: "United Arab Emirates", QA: "Qatar", BH: "Bahrain",
  DE: "Germany", NL: "Netherlands", BE: "Belgium", FR: "France", IE: "Ireland",
  IT: "Italy", ES: "Spain", SE: "Sweden", FI: "Finland", PL: "Poland",
  AT: "Austria", DK: "Denmark", NO: "Norway", CH: "Switzerland", GB: "United Kingdom",
  IN: "India", BR: "Brazil", US: "United States", CA: "Canada", MX: "Mexico",
  CL: "Chile", JP: "Japan", KR: "South Korea", SG: "Singapore", AU: "Australia",
  NZ: "New Zealand", ID: "Indonesia", MY: "Malaysia", TH: "Thailand", TW: "Taiwan",
  HK: "Hong Kong", CN: "China", IL: "Israel", ZA: "South Africa", GR: "Greece",
  CZ: "Czechia", PT: "Portugal", LU: "Luxembourg", EU: "European Union (multi-region)",
  "US-CA": "California", UNKNOWN: "unknown location", LOCAL: "local / in-cluster",
});
const NAMES = lookupTable(COUNTRY_NAMES);

/** A known cloud region. */
export interface RegionInfo {
  provider: Provider;
  region: string;
  country: string;
  /** City as given by the provider ("" when absent, null when the table says null). */
  city: string | null;
}

const GCP_ZONE = new RegExp(`^(${PY_WORD}+-${PY_WORD}+${PY_DIGIT})-[a-f]$`, "u");
const AWS_AZ = new RegExp(`^((?:${PY_WORD}+-)+${PY_DIGIT})[a-f]$`, "u");
const WORD_SEPARATORS = new RegExp(`[${PY_SPACE}_-]`, "gu");

/**
 * Provider, normalised region, country and city for a known cloud region, else null.
 * Accepts GCP zones ("europe-west3-a") and AWS availability zones ("us-east-1a").
 */
export function lookup(region: string): RegionInfo | null {
  let key = pyStrip(region).toLowerCase();
  key = key.replace(GCP_ZONE, "$1");
  key = key.replace(AWS_AZ, "$1");
  for (const provider of PROVIDERS) {
    const entry = PROVIDER_TABLES.get(provider)?.get(key);
    if (entry) {
      return { provider, region: key, country: entry.country,
               city: pyGet(entry, "city", "") as string | null };
    }
  }
  return null;
}

/** ISO country for a region, "EU" for the EU multi-region, LOCAL or UNKNOWN. */
export function regionCountry(region: string): string {
  const key = pyStrip(region).toLowerCase();
  if (key === "local") return LOCAL;
  const entry = lookup(key);
  if (entry) return entry.country;
  if (MULTI.has(key)) return MULTI.get(key) || UNKNOWN;
  return WORDS.get(key.replace(WORD_SEPARATORS, "")) ?? UNKNOWN;
}

/** True when the value is a known cloud region or zone. */
export function isKnownRegion(value: string): boolean {
  return lookup(value) !== null;
}

/** Human description, e.g. "europe-west3 (Frankfurt, Germany)". */
export function describe(region: string): string {
  const entry = lookup(region);
  const country = regionCountry(region);
  let place = NAMES.get(country) ?? country;
  if (entry && entry.city) place = `${entry.city}, ${place}`;
  return `${region} (${place})`;
}

/** Display name of a location code (falls back to the code itself). */
export function countryName(country: string): string {
  return NAMES.get(country) ?? country;
}

/** Countries a location code may stand for ("EU" multi-region expands to the member states). */
export function expand(country: string): Set<string> {
  return country === "EU" ? new Set(EU_MEMBERS) : new Set([country]);
}

/** Known regions located in any of the given countries (optionally for one provider), sorted. */
export function regionsIn(countries: Iterable<string>, provider?: string | null): string[] {
  const wanted = new Set(countries);
  const out: string[] = [];
  for (const prov of PROVIDERS) {
    if (provider && prov !== provider) continue;
    for (const [name, entry] of PROVIDER_TABLES.get(prov) ?? []) {
      if (wanted.has(entry.country)) out.push(name);
    }
  }
  return pySorted(out);
}
