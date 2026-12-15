/**
 * Amanah engine: the deterministic core of Amanah Breach Clock.
 *
 * - Law packs (data): six privacy laws with sources and `verified` flags.
 * - `resolve()`: which laws apply and why, and the transfer status of every data flow.
 * - `assess()` / `remediation()`: one transfer under one law, and ranked fixes.
 * - `computeBreachClocks()`: notification deadlines in UTC, a local time zone and the
 *   Umm al-Qura calendar.
 * - Validators: Saudi ID / Iqama, IBAN, Aadhaar, NINO, SSN, Emirates ID, PAN.
 *
 * Legal outcomes come only from this engine and the pack data, never from an LLM.
 * Engineering aid, not legal advice (see `DISCLAIMER`).
 *
 * @packageDocumentation
 */

export {
  DISCLAIMER, loadPacks, packById, packsForIdentifier, packsForSensitive,
  type BreachDuty, type Claim, type InForceStage, type Pack, type Trigger,
} from "./packs.js";

export {
  ALLOWED, NEEDS_MECHANISM, UNKNOWN, RESTRICTED, STATUS_ORDER,
  assess, inForceStatus, inTerritory, isoDate, marketMatches, remediation, resolve, summaryLine,
  territory, worst,
  type Assessment, type Deployment, type Destination, type EngineConfig, type Evidence,
  type InForceStatus, type PackSummary, type RemediationOption, type Resolution,
  type ResolveOptions, type Transfer, type TransferAssessment, type TransferStatus,
} from "./jurisdiction.js";

export { ConfigError, normaliseConfig, type NormalisedConfig } from "./config.js";

export {
  COUNTRY_NAMES, EEA_MEMBERS, EU_MEMBERS, LOCAL, UNKNOWN as UNKNOWN_LOCATION,
  countryName, describe, expand, isKnownRegion, lookup, regionCountry, regionTable, regionsIn,
  type Provider, type RegionInfo, type RegionTable,
} from "./regions.js";

export {
  AUDIENCES, HIJRI_MONTHS_AR, HIJRI_MONTHS_EN, PER_PACK, UMM_AL_QURA_CROSS_CHECKED,
  breachClocks, clockState, clocksForResolution, computeBreachClocks, earliestClock,
  formatUtc, localDateTime, parseInstant, ummAlQura, ummAlQuraFromGregorian,
  type Audience, type BreachClock, type BreachClockRequest, type ClockOptions, type ClockState,
  type LocalDateTime, type UmmAlQuraDate,
} from "./clocks.js";

export {
  IBAN_LENGTHS, PAN_HOLDER_TYPES, SA_MOI_KINDS, foldArabicDigits,
  ibanCheckDigits, ibanCountry, isValidAadhaar, isValidEmiratesId, isValidNino, isValidPan,
  isValidSaIban, isValidSaudiId, isValidSsn, luhnCheckDigit, normalizeSaMobile, panHolderType,
  saIbanCheckDigits, saudiIdCheckDigit, saudiIdKind, saudiMoiNumberKind, verhoeffCheckDigit,
} from "./validators.js";

export {
  addMonths, addUsBusinessDays, isUsBusinessDay, loadRegimes, profileClocks, regimeById,
  regimeClocks, regimeStageOf, usFederalHolidays, zonedInstant,
  type Regime, type RegimeClock, type RegimeFacts, type RegimeOptions, type RegimeStage,
} from "./regimes.js";
