/**
 * Deterministic jurisdiction resolver (no LLM). Port of amanah_scan/jurisdiction.py.
 *
 * Which privacy laws apply is inferred from where the systems are deployed, the markets
 * served, the controller's country and where personal data is sent. Each outbound
 * destination then gets a transfer assessment per applicable law and ranked
 * remediation options.
 *
 * Output objects keep the Python key names (snake_case) so results are byte-compatible
 * with the Amanah scanner and its golden fixtures.
 */

import { DISCLAIMER, loadPacks, type Pack } from "./packs.js";
import { pyGet, pySorted, pyStr, pyStrip, truthy } from "./py.js";
import * as regions from "./regions.js";

/** Transfer statuses, best first. */
export const ALLOWED = "allowed";
export const NEEDS_MECHANISM = "needs-mechanism";
export const UNKNOWN = "unknown";
export const RESTRICTED = "restricted";
/** Worst last: unknown is treated conservatively, just below an outright restriction. */
export const STATUS_ORDER = [ALLOWED, NEEDS_MECHANISM, UNKNOWN, RESTRICTED] as const;
export type TransferStatus = (typeof STATUS_ORDER)[number];

const TRIGGERS: Readonly<Record<string, string>> = {
  processing_in_territory: "processing in {where}",
  data_subjects_in_territory: "data subjects in {where}",
  establishment: "controller established in {where}",
};
const PROVIDER_HOSTS: readonly [regions.Provider, string][] = [
  ["gcp", "googleapis.com"], ["aws", "amazonaws.com"], ["azure", "azure."],
];

// --- input and output shapes -------------------------------------------------------------

/** Where a deployment claim came from: a file line, or an IaC plan address. */
export type Evidence =
  | { file: string; line: number; [key: string]: unknown }
  | { address: string; plan?: string; [key: string]: unknown };

/** A system deployed in a cloud region. `country` is usually `regionCountry(region)`. */
export interface Deployment {
  region: string;
  country: string;
  evidence: Evidence;
  [key: string]: unknown;
}

/** An outbound data flow (a scanner destination record, or a Data Map system). */
export interface Destination {
  file: string;
  line: number;
  kind: string;
  url: string;
  region: string;
  country: string;
  personal_data: boolean;
  pseudonymised: boolean;
  test_file: boolean;
  /** Set by `resolve()` (mutated in place, as in Python). */
  transfer?: Transfer | null;
  [key: string]: unknown;
}

/** amanah.yml settings (see `normaliseConfig`). */
export interface EngineConfig {
  markets?: string[];
  controller_country?: string | null;
  deploy_regions?: string[];
  [key: string]: unknown;
}

/** Transfer status of personal data from a law's territory to a destination country. */
export interface Assessment {
  status: string;
  verified: boolean;
  reason: string;
}

/** One law's view of a transfer. */
export interface TransferAssessment extends Assessment {
  pack_id: string | null;
  law: string | null;
  route?: string;
}

/** A remediation option, least disruptive first. */
export interface RemediationOption {
  option: "pseudonymise" | "pin-region" | "document-mechanism";
  action: string;
  satisfies?: string[];
  note?: string;
}

/** Transfer result for one destination. */
export interface Transfer {
  source_countries: string[];
  destination_country: string;
  route: string;
  status: string;
  assessments: TransferAssessment[];
  remediation: RemediationOption[];
}

/** Commencement status of a phased law. */
export interface InForceStatus {
  label: "not yet fully in force" | "in force";
  full_commencement: string;
  verified: boolean;
  stages_in_force: string[];
}

/** A law that applies, with the reasons why. */
export interface PackSummary {
  id: string;
  name: string;
  short_name: string;
  jurisdiction: string;
  why: string[];
  data_origins: string[];
  regulator: string | null;
  regulator_url: string | null;
  breach_notification_to_regulator: string | null;
  breach_notification_verified: boolean;
  processor_obligations_only: boolean;
  caveats: string[];
  in_force?: InForceStatus;
  label?: string;
}

/** The data-map `jurisdiction` section. */
export interface Resolution {
  disclaimer: string;
  config: string | null;
  markets: string[];
  controller_country: string | null;
  deployments: (Deployment & { location: string })[];
  home_countries: string[];
  assumptions: string[];
  applicable_packs: PackSummary[];
  transfers: Record<string, unknown>[];
  deployment_transfers: Record<string, unknown>[];
}

interface ApplicablePack extends Pack {
  _why: string[];
  _origins: string[];
  _hosting_only: boolean;
  _in_force: InForceStatus | null;
  _caveats: string[];
}

// --- helpers -----------------------------------------------------------------------------

/** The worst status in the list (allowed for an empty list). Throws on an unknown status. */
export function worst(statuses: Iterable<string>): string {
  let best: string = ALLOWED;
  let bestIndex = -1;
  for (const status of statuses) {
    const index = (STATUS_ORDER as readonly string[]).indexOf(status);
    if (index < 0) throw new RangeError(`${JSON.stringify(status)} is not a transfer status`);
    if (index > bestIndex) {
      best = status;
      bestIndex = index;
    }
  }
  return best;
}

/** A pack's territory as a set of location codes. */
export function territory(pack: Pack): Set<string> {
  return new Set(pack.territory ?? []);
}

function isSubset(a: Set<string>, b: Set<string>): boolean {
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

/** A location code (ISO country, "EU" multi-region or "US-CA") is inside a pack's territory. */
export function inTerritory(country: string, pack: Pack): boolean {
  const terr = territory(pack);
  if (terr.has(country)) return true;
  const expanded = regions.expand(country);
  return expanded.size > 1 && isSubset(expanded, terr);
}

/** The pack territory a declared market falls in ("US" covers California residents). */
export function marketMatches(market: string, pack: Pack): string | null {
  if (inTerritory(market, pack)) return market;
  return pySorted(territory(pack)).find((t) => t.startsWith(`${market}-`)) ?? null;
}

function cite(pack: Pack, trigger: string): string {
  const spec = (pack.triggers ?? {})[trigger] ?? {};
  const name = pyStr(pyGet(pack, "short_name", pack.name));
  if (truthy(spec.article) && truthy(spec.verified)) return `${name} ${pyStr(spec.article)}`;
  return `${name} (territorial scope; article not verified)`;
}

function where(pack: Pack): string {
  const name = pack.jurisdiction_name;
  return pyStr(truthy(name) ? name : pyGet(pack, "jurisdiction", ""));
}

function evidenceText(evidence: Evidence): string {
  if ("address" in evidence) {
    return `${pyStr(pyGet(evidence, "plan", "plan"))}: ${pyStr(evidence.address)}`;
  }
  const e = evidence as { file: unknown; line: unknown };
  return `${pyStr(e.file)}:${pyStr(e.line)}`;
}

function applicability(pack: Pack, deployments: Deployment[], markets: string[],
                       controller: string | null | undefined, destinations: Destination[],
                       fired: Set<string>): string[] {
  const triggers = pack.triggers ?? {};
  const why: string[] = [];
  const applies = (name: string): boolean => truthy((triggers[name] ?? {}).applies);
  const reason = (name: string, text: string): void => {
    fired.add(name);
    const template = TRIGGERS[name] as string;
    why.push(`${text} -> ${template.replace("{where}", where(pack))} -> ${cite(pack, name)}`);
  };

  if (applies("processing_in_territory")) {
    for (const dep of deployments) {
      if (inTerritory(dep.country, pack)) {
        reason("processing_in_territory", `Deployed in ${regions.describe(dep.region)}`
          + ` [${evidenceText(dep.evidence)}]`);
      }
    }
    for (const dest of destinations) {
      if (truthy(dest.personal_data) && inTerritory(dest.country, pack)) {
        reason("processing_in_territory", `Personal data sent to ${pyStr(dest.kind)} endpoint`
          + ` in ${regions.describe(dest.region)} [${pyStr(dest.file)}:${pyStr(dest.line)}]`);
      }
    }
  }
  if (applies("data_subjects_in_territory")) {
    for (const market of markets) {
      const matched = marketMatches(market, pack);
      if (matched) {
        const extra = matched === market ? "" : ` (includes ${matched} residents)`;
        reason("data_subjects_in_territory", `Market ${market} declared in amanah.yml${extra}`);
      }
    }
  }
  if (applies("establishment") && controller && inTerritory(controller, pack)) {
    reason("establishment", `controller_country ${controller} declared in amanah.yml`);
  }
  return why;
}

/**
 * Pack text for a law that applies only because of where processing happens (e.g. the
 * GDPR via an EU region: processor obligations, not controller obligations).
 */
function hostingOnly(pack: Pack, fired: Set<string>): string | null {
  const note = ((pack.triggers ?? {}).processing_in_territory ?? {}).hosting_only;
  if (truthy(note) && fired.size === 1 && fired.has("processing_in_territory")) {
    const n = note as { why: string; verified?: boolean };
    return pyStr(n.why) + (truthy(n.verified) ? "" : " (unverified)");
  }
  return null;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Validate an ISO calendar date (YYYY-MM-DD), like Python's date.fromisoformat. */
export function isoDate(value: string): string {
  const m = ISO_DATE.exec(value);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const probe = new Date(Date.UTC(2000, mo - 1, d));
    probe.setUTCFullYear(y);
    if (y >= 1 && probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1
        && probe.getUTCDate() === d) {
      return value;
    }
  }
  throw new RangeError(`Invalid isoformat string: ${JSON.stringify(value)}`);
}

/** Today's date in the runtime's local time zone (Python's date.today()). */
export function localToday(now: Date = new Date()): string {
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Commencement status of a phased law, or null when the pack has no `in_force` section.
 * @param today ISO date (YYYY-MM-DD); defaults to the runtime's local date.
 */
export function inForceStatus(pack: Pack, today?: string | null): InForceStatus | null {
  const spec = pack.in_force;
  if (!truthy(spec) || !spec) return null;
  const day = isoDate(today || localToday());
  const until = isoDate(spec.full_commencement_latest || spec.full_commencement);
  const started = (spec.stages ?? []).filter((s) => isoDate(s.date) <= day);
  const label = day < until ? "not yet fully in force" : "in force";
  return {
    label, full_commencement: spec.full_commencement, verified: truthy(spec.verified),
    stages_in_force: started.map((s) => s.provisions),
  };
}

function caveats(pack: Pack, inForce: InForceStatus | null): string[] {
  const out: string[] = [];
  if (inForce && inForce.label !== "in force") {
    out.push(`${pack.short_name} is ${inForce.label}: the substantive obligations `
      + `commence on or about ${inForce.full_commencement}`
      + (inForce.verified ? "" : " (computed date, unverified)")
      + ". Findings describe obligations that are not yet enforceable.");
  }
  for (const caveat of pack.caveats ?? []) {
    const unverified = !truthy(caveat.verified) && !caveat.text.includes("unverified");
    out.push(caveat.text + (unverified ? " (unverified)" : ""));
  }
  return out;
}

/** Transfer status of personal data from a pack's territory to `destCountry`. */
export function assess(destCountry: string, pack: Pack): Assessment {
  const rule = pack.cross_border || {};
  const verified = truthy(rule.verified);
  if (destCountry === regions.UNKNOWN) {
    return { status: UNKNOWN, verified,
             reason: "destination location unknown: treat as a cross-border transfer" };
  }
  if (inTerritory(destCountry, pack)) {
    return { status: ALLOWED, verified: true, reason: `destination stays within ${where(pack)}` };
  }
  const restricted = (pack.restricted_destinations || {}).countries ?? [];
  if (restricted.includes(destCountry)) {
    return { status: RESTRICTED, verified,
             reason: `${destCountry} is on the ${pack.short_name} restricted list` };
  }
  const adequacy = pack.adequacy || {};
  const partial = (adequacy.partial ?? []).find((p) => p.country === destCountry) ?? null;
  if (!partial && isSubset(regions.expand(destCountry), new Set(adequacy.countries ?? []))) {
    return { status: ALLOWED, verified: truthy(adequacy.verified),
             reason: `${regions.countryName(destCountry)} is on the official `
               + `${pack.short_name} adequacy list` };
  }
  let status = pyGet(rule, "default_status", UNKNOWN) as string;
  let reason = pyGet(rule, "summary", "") as string;
  if (partial && status !== ALLOWED) {
    status = NEEDS_MECHANISM;
    reason = pyStrip(`partial adequacy only: ${pyStr(partial.scope)}. ${pyStr(reason)}`);
  }
  return { status, verified, reason };
}

function provider(dest: Partial<Destination>): string | null {
  const entry = regions.lookup(pyGet(dest, "region", "") as string);
  if (entry) return entry.provider;
  const url = pyGet(dest, "url", "") as string;
  return PROVIDER_HOSTS.find(([, host]) => url.includes(host))?.[0] ?? null;
}

/** Regions in the countries already deployed to first (least disruptive). */
function preferHome(candidates: string[], home: readonly string[]): string[] {
  const away = (r: string): number => (home.includes(regions.regionCountry(r)) ? 0 : 1);
  return [...candidates].sort((a, b) => away(a) - away(b));
}

/**
 * Remediation options for a destination, least disruptive first: pseudonymise, pin the
 * region in-jurisdiction, document a transfer mechanism.
 * @param blocking the applicable packs whose assessment is not "allowed"
 * @param home countries already deployed to (preferred regions)
 */
export function remediation(dest: Destination, blocking: readonly Pack[],
                            home: readonly string[] = []): RemediationOption[] {
  const options: RemediationOption[] = [];
  if (truthy(pyGet(dest, "personal_data", null)) && !truthy(pyGet(dest, "pseudonymised", null))) {
    options.push({
      option: "pseudonymise",
      action: `Call pseudonymise()/redact() on personal data in ${pyStr(dest.file)} before `
        + "it is sent; only tokens leave the jurisdiction.",
      note: "Pseudonymised data can still be personal data; keep the key in-jurisdiction.",
    });
  }
  const prov = provider(dest);
  if (prov && blocking.length > 0) {
    let common = territory(blocking[0] as Pack);
    for (const p of blocking.slice(1)) {
      const t = territory(p);
      common = new Set([...common].filter((c) => t.has(c)));
    }
    const candidates = preferHome(regions.regionsIn(common, prov), home);
    if (candidates.length > 0) {
      options.push({
        option: "pin-region",
        action: `Pin the ${pyStr(dest.kind)} endpoint to ${candidates.slice(0, 4).join(", ")}`,
        satisfies: blocking.map((p) => p.id),
      });
    } else {
      for (const pack of blocking) {
        const own = preferHome(regions.regionsIn(territory(pack), prov), home);
        if (own.length > 0) {
          options.push({
            option: "pin-region",
            action: `Pin the ${pyStr(dest.kind)} endpoint to ${own.slice(0, 4).join(", ")}`,
            satisfies: [pack.id],
            note: "No single region satisfies every applicable law.",
          });
        }
      }
    }
  }
  for (const pack of blocking) {
    const mechanisms = (pack.cross_border?.mechanisms ?? []).map((m) => m.name);
    options.push({
      option: "document-mechanism",
      action: `Document a ${pack.short_name} transfer mechanism`
        + (mechanisms.length > 0 ? `: ${mechanisms.join("; ")}` : ""),
      satisfies: [pack.id],
    });
  }
  return options;
}

function transferFor(src: string[], dest: Destination, applicable: ApplicablePack[]): Transfer {
  const assessments: TransferAssessment[] = [];
  for (const pack of applicable) {
    const origins = pack._origins;
    if (origins.length === 0) continue;   // the law applies only to the destination side
    const result = assess(dest.country, pack);
    assessments.push({ pack_id: pack.id, law: pack.short_name,
                       route: `${origins.join("/")} -> ${dest.country}`, ...result });
  }
  if (applicable.length === 0) {
    assessments.push({ pack_id: null, law: null, status: UNKNOWN, verified: false,
                       reason: "no applicable law could be determined: declare markets "
                         + "in amanah.yml or add deployment evidence" });
  }
  const status = worst(assessments.map((a) => a.status));
  const blocking = applicable.filter((p) => assessments.some(
    (a) => a.pack_id === p.id && a.status !== ALLOWED));
  return {
    source_countries: src, destination_country: dest.country,
    route: `${src.join("/") || regions.UNKNOWN} -> ${dest.country}`,
    status, assessments,
    remediation: status !== ALLOWED ? remediation(dest, blocking, src) : [],
  };
}

/** Options for `resolve()`. */
export interface ResolveOptions {
  /** Path or label of the configuration (shown as deployment evidence). */
  configSource?: string | null;
  /** Packs to consider; defaults to all six. */
  packs?: readonly Pack[];
  /** ISO date used for phased commencement; defaults to the runtime's local date. */
  today?: string | null;
}

/**
 * Build the data-map `jurisdiction` section: which laws apply and why, and the transfer
 * assessment of every destination and deployment.
 *
 * Each destination record gains a `transfer` key (mutated in place, as in the Python
 * engine): null when no transfer assessment is needed.
 */
export function resolve(config: EngineConfig, deployments: readonly Deployment[],
                        destinations: Destination[], options: ResolveOptions = {}): Resolution {
  const packs = options.packs ?? loadPacks();
  const configSource = options.configSource ?? null;
  const markets = [...(config.markets ?? [])];
  const controller = (pyGet(config, "controller_country", null) as string | null) ?? null;
  const deps: Deployment[] = [...deployments, ...(config.deploy_regions ?? []).map((r) => ({
    region: r, country: regions.regionCountry(r),
    evidence: { file: configSource || "amanah.yml", line: 0 },
  }))];
  const assumptions: string[] = [];
  if (deps.length === 0) {
    assumptions.push("No deployment evidence found (CI region variables, IaC, OpenTofu "
      + "plan, k8s/Cloud Run labels); processing location is unknown.");
  }
  if (markets.length === 0) {
    assumptions.push("No markets declared; add `markets: [..]` to amanah.yml.");
  }

  const personalDests = destinations.filter((d) => truthy(d.personal_data) && !truthy(d.test_file));
  const applicable: ApplicablePack[] = [];
  for (const pack of packs) {
    const fired = new Set<string>();
    const why = applicability(pack, deps, markets, controller, personalDests, fired);
    if (why.length > 0) {
      const hosting = hostingOnly(pack, fired);
      if (hosting) why.push(`Scope: ${hosting}`);
      const origins = new Set(deps.filter((d) => inTerritory(d.country, pack)).map((d) => d.country));
      for (const m of markets) if (marketMatches(m, pack)) origins.add(m);
      if (controller && inTerritory(controller, pack)) origins.add(controller);
      const inForce = inForceStatus(pack, options.today);
      applicable.push({ ...pack, _why: why, _origins: pySorted(origins),
                        _hosting_only: truthy(hosting), _in_force: inForce,
                        _caveats: caveats(pack, inForce) });
    }
  }

  const depCountries = pySorted(new Set(deps.map((d) => d.country)));
  const home = depCountries.length > 0 ? depCountries : pySorted(new Set(markets));
  for (const dest of destinations) {
    dest.transfer = null;
    const inHome = home.includes(dest.country);
    if (dest.country === regions.LOCAL || (inHome && applicable.length === 0)) continue;
    const transfer = transferFor(home, dest, applicable);
    if (!(inHome && transfer.status === ALLOWED)) dest.transfer = transfer;
  }

  const deploymentTransfers: Record<string, unknown>[] = [];
  for (const dep of deps) {
    // Difference from the Python engine: a local / in-cluster deployment never crosses a
    // border, so it is skipped here exactly as LOCAL destinations are skipped above.
    if (dep.country === regions.LOCAL) continue;
    for (const pack of applicable) {
      if (pack._origins.length === 0 || inTerritory(dep.country, pack)) continue;
      const result = assess(dep.country, pack);
      deploymentTransfers.push({
        region: dep.region, country: dep.country, evidence: dep.evidence,
        pack_id: pack.id, law: pack.short_name,
        route: `${pack._origins.join("/")} -> ${dep.country}`, ...result,
      });
    }
  }

  return {
    disclaimer: DISCLAIMER,
    config: configSource,
    markets,
    controller_country: controller,
    deployments: deps.map((dep) => ({ ...dep, location: regions.describe(dep.region) })),
    home_countries: home,
    assumptions,
    applicable_packs: applicable.map(packSummary),
    transfers: destinations.filter((d) => truthy(pyGet(d, "transfer", null))).map((d) => ({
      file: d.file, line: d.line, kind: d.kind, url: d.url, region: d.region,
      personal_data: d.personal_data, pseudonymised: d.pseudonymised, ...(d.transfer as Transfer),
    })),
    deployment_transfers: deploymentTransfers,
  };
}

function packSummary(pack: ApplicablePack): PackSummary {
  const breach = (pack.breach_notification || {}).regulator || {};
  const regulator = pack.regulator || {};
  const summary: PackSummary = {
    id: pack.id, name: pack.name, short_name: pack.short_name,
    jurisdiction: pack.jurisdiction, why: pack._why,
    data_origins: pack._origins,
    regulator: (pyGet(regulator, "name", null) as string | null),
    regulator_url: (pyGet(regulator, "url", null) as string | null),
    breach_notification_to_regulator: (pyGet(breach, "deadline", null) as string | null),
    breach_notification_verified: truthy(breach.verified),
    processor_obligations_only: pack._hosting_only,
    caveats: pack._caveats,
  };
  if (pack._in_force) {
    summary.in_force = pack._in_force;
    summary.label = pack._in_force.label;
  }
  return summary;
}

/** Compact form of a resolution (the AMANAH-JURISDICTION job-log marker in Amanah). */
export function summaryLine(section: Resolution): Record<string, unknown> {
  const counts: Record<string, number> = {};
  for (const t of section.transfers) {
    const status = t.status as string;
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return {
    deployments: pySorted(new Set(section.deployments.map((d) => `${d.region}=${d.country}`))),
    markets: section.markets,
    packs: section.applicable_packs.map((p) => ({
      id: p.id, law: p.short_name, why: p.why,
      ...(p.label ? { label: p.label } : {}),
      ...(p.caveats.length > 0 ? { caveats: p.caveats } : {}),
    })),
    transfers: counts,
    disclaimer: section.disclaimer,
  };
}
