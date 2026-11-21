/**
 * Normalise the engine configuration (the amanah.yml values: markets served, the
 * controller's country and optional deployment regions). Port of `normalise()` in
 * amanah_scan/config.py; the YAML file parsing itself is not needed in Forge.
 */

import type { EngineConfig } from "./jurisdiction.js";

/** Raised for a configuration value that is not a valid location code. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

const LIST_KEYS = new Set(["markets", "deploy_regions"]);
const SCALAR_KEYS = new Set(["controller_country"]);
const COUNTRY = /^[A-Z]{2}(?:-[A-Z0-9]{1,3})?$/;

/** Normalised configuration: upper-case country codes, lower-case region names. */
export interface NormalisedConfig {
  markets: string[];
  controller_country: string | null;
  deploy_regions: string[];
}

/**
 * Validate and normalise a configuration. Unknown keys are ignored. Markets and the
 * controller country must be ISO 3166 codes, optionally with a subdivision ("US-CA").
 * @throws ConfigError for an invalid country code
 */
export function normaliseConfig(config: EngineConfig): NormalisedConfig {
  const out: Record<string, unknown> = { markets: [], controller_country: null, deploy_regions: [] };
  for (const [key, value] of Object.entries(config)) {
    if (!LIST_KEYS.has(key) && !SCALAR_KEYS.has(key)) continue;
    out[key] = value;
  }
  const markets = (out.markets as string[]).map((m) => m.toUpperCase());
  let controller = out.controller_country as string | null;
  if (controller) controller = controller.toUpperCase();
  for (const code of [...markets, ...(controller ? [controller] : [])]) {
    if (!COUNTRY.test(code)) {
      throw new ConfigError(`not an ISO 3166 country code: ${JSON.stringify(code)}`);
    }
  }
  const deployRegions = (out.deploy_regions as string[]).map((r) => r.toLowerCase());
  return { markets, controller_country: controller, deploy_regions: deployRegions };
}
