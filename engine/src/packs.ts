/**
 * Regulation packs: one JSON file per law (data, not code), copied unchanged from
 * Amanah (amanah_scan/jurisdictions/*.json). Port of amanah_scan/jurisdictions/__init__.py.
 *
 * The packs are an engineering aid, not legal advice. Every legal claim carries a
 * `source` URL and a `verified` flag; unverified claims say so in a `note`.
 */

import aePdpl from "./packs/ae-pdpl.json" with { type: "json" };
import euGdpr from "./packs/eu-gdpr.json" with { type: "json" };
import inDpdp from "./packs/in-dpdp.json" with { type: "json" };
import saPdpl from "./packs/sa-pdpl.json" with { type: "json" };
import ukGdpr from "./packs/uk-gdpr.json" with { type: "json" };
import usCaCcpa from "./packs/us-ca-ccpa.json" with { type: "json" };
import { EEA_MEMBERS } from "./regions.js";

/** Shown with every engine result. */
export const DISCLAIMER =
  "Engineering aid, not legal advice. Packs summarise official sources; confirm " +
  "obligations with qualified counsel.";

/** A sourced legal claim. `verified` is false when the claim could not be confirmed. */
export interface Claim {
  source?: string;
  verified?: boolean;
  note?: string;
  [key: string]: unknown;
}

/** One territorial-scope trigger of a law. */
export interface Trigger extends Claim {
  applies?: boolean;
  article?: string | null;
  hosting_only?: { why: string; verified?: boolean; [key: string]: unknown };
}

/** A breach-notification duty towards the regulator or the individuals affected. */
export interface BreachDuty extends Claim {
  /** Deadline as worded in the pack. */
  deadline?: string;
  /** Fixed number of hours from awareness, or null when the law sets none. */
  hours?: number | null;
  article?: string;
  condition?: string;
}

/** A phased commencement stage. */
export interface InForceStage extends Claim {
  date: string;
  provisions: string;
}

/** A law pack. Only the fields the engine reads are typed; the rest pass through. */
export interface Pack {
  id: string;
  name: string;
  short_name: string;
  jurisdiction: string;
  jurisdiction_name?: string;
  disclaimer?: string;
  territory?: string[];
  triggers?: Record<string, Trigger | null>;
  regulator?: { name?: string | null; url?: string | null; [key: string]: unknown } | null;
  breach_notification?: { regulator?: BreachDuty | null; individuals?: BreachDuty | null } | null;
  cross_border?: (Claim & {
    default_status?: string;
    summary?: string;
    mechanisms?: { name: string; [key: string]: unknown }[];
  }) | null;
  adequacy?: (Claim & {
    countries?: string[];
    partial?: { country: string; scope: string; [key: string]: unknown }[];
  }) | null;
  restricted_destinations?: (Claim & { countries?: string[] }) | null;
  sensitive_data?: (Claim & { scanner_categories?: string[] }) | null;
  identifiers?: { kind?: string; [key: string]: unknown }[];
  in_force?: (Claim & {
    full_commencement: string;
    full_commencement_latest?: string | null;
    stages?: InForceStage[];
  }) | null;
  caveats?: (Claim & { text: string })[];
  sources?: { url: string; [key: string]: unknown }[];
  [key: string]: unknown;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as object)) deepFreeze(child);
  }
  return value;
}

// Sorted by file name, like Python's sorted(PACK_DIR.glob("*.json")).
const PACKS: readonly Pack[] = deepFreeze(
  [aePdpl, euGdpr, inDpdp, saPdpl, ukGdpr, usCaCcpa] as unknown as Pack[],
);

/** All six law packs, in file-name order. The objects are deeply frozen. */
export function loadPacks(): readonly Pack[] {
  return PACKS;
}

/** The pack with this id. Throws when there is none. */
export function packById(packId: string): Pack {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) throw new RangeError(`no law pack with id ${JSON.stringify(packId)}`);
  return pack;
}

/** Packs that list an identifier kind (or, for generic IBANs, cover its country). */
export function packsForIdentifier(kind: string, country?: string | null): Pack[] {
  if (kind === "iban" && country) {
    return PACKS.filter((p) => (p.territory ?? []).includes(country)
      || (EEA_MEMBERS.has(country) && p.id === "eu-gdpr"));
  }
  return PACKS.filter((p) => (p.identifiers ?? []).some((i) => i.kind === kind));
}

/** Packs among `packs` whose sensitive-data section lists a scanner category. */
export function packsForSensitive(category: string, packs: readonly Pack[]): Pack[] {
  return packs.filter((p) => (p.sensitive_data?.scanner_categories ?? []).includes(category));
}
