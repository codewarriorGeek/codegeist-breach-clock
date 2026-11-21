# @amanah/engine

The deterministic core of **Amanah Breach Clock** (Codegeist 2026): a TypeScript port of the
Amanah privacy engine (`amanah/scanner/amanah_scan`). It decides which privacy laws apply and
why, assesses cross-border transfers, computes breach-notification deadlines and validates
national identifiers.

Legal outcomes come only from this engine and the law-pack data. An LLM may extract facts or
write prose around the engine's fields, but it never computes a law, a deadline or a transfer
status. Engineering aid, not legal advice (`DISCLAIMER`).

- TypeScript (strict), ESM, Node 22. No runtime dependencies, no I/O, no network.
- Dev dependencies: `typescript` and `vitest` only.
- Output objects keep the Python key names (snake_case), so results are interchangeable with
  the Amanah scanner and are checked against it by golden tests.

## Layout

| Path | What |
|---|---|
| `src/packs/*.json` | The six law packs, copied unchanged from Amanah |
| `src/regions.json` | Cloud region to country table, copied unchanged from Amanah |
| `src/packs.ts` | Pack loading and lookup (port of `jurisdictions/__init__.py`) |
| `src/regions.ts` | Region lookup (port of `regions.py`) |
| `src/jurisdiction.ts` | Resolver, transfer assessment, remediation, caveats (port of `jurisdiction.py`) |
| `src/config.ts` | `normaliseConfig` (port of `normalise()` in `config.py`) |
| `src/validators.ts` | Identifier validators (port of `validators.py`) |
| `src/clocks.ts` | Breach clocks: UTC, local time zone, Umm al-Qura |
| `src/py.ts` | Internal helpers that reproduce Python string semantics |
| `src/index.ts` | Public API |
| `fixtures/gen_fixtures.py` | Generates the golden fixtures from the real Python code |
| `test/` | Golden tests and clock unit tests |

## Public API

```ts
import {
  resolve, computeBreachClocks, clocksForResolution, clockState, assess, packById,
  regionCountry, isValidSaudiId,
} from "@amanah/engine";

// 1. Which laws apply, and why
const section = resolve(
  { markets: ["SA", "AE", "DE"], controller_country: "SA" },
  [{ region: "eu-central-1", country: regionCountry("eu-central-1"),
     evidence: { file: "data-map", line: 0 } }],
  [],                                   // outbound destinations (mutated: gain `transfer`)
);
section.applicable_packs.map((p) => p.id);   // ["ae-pdpl", "eu-gdpr", "sa-pdpl"]

// 2. Breach clocks from the time of awareness
const clocks = clocksForResolution(section, "2026-12-05T03:10:00Z", { timeZone: "Asia/Riyadh" });
// sa-pdpl regulator: deadline_utc "2026-12-08T03:10:00Z",
//   deadline_local.label "08 December 2026, 06:10 Asia/Riyadh (UTC+3)",
//   deadline_umm_al_qura.label "1448-06-28 (28 Jumada al-Akhirah 1448 AH / 28 جمادى الآخرة 1448 هـ)"
// ae-pdpl: hours null, deadline_label "per pack, see skill" (no fixed hours in the Decree-Law)
clockState(clocks[2]!, new Date());   // "running" | "due-24h" | "due-6h" | "overdue" | ...

// 3. One transfer under one law
assess("US", packById("sa-pdpl"));   // { status: "needs-mechanism", verified: true, reason }
```

### Packs (`packs.ts`)
- `loadPacks()`: the six packs (deeply frozen), in file-name order.
- `packById(id)`: throws `RangeError` for an unknown id.
- `packsForIdentifier(kind, country?)`, `packsForSensitive(category, packs)`.
- `DISCLAIMER`.

### Jurisdiction (`jurisdiction.ts`)
- `resolve(config, deployments, destinations, { configSource?, packs?, today? })`: the
  data-map `jurisdiction` section (`applicable_packs` with `why`, citations, caveats and
  commencement status; `transfers`; `deployment_transfers`; `assumptions`).
- `assess(destCountry, pack)`: `allowed`, `needs-mechanism`, `unknown` or `restricted`, with
  the reason and the pack's `verified` flag.
- `remediation(dest, blockingPacks, home)`: pseudonymise, pin a region, document a mechanism.
- `summaryLine(section)`, `inForceStatus(pack, today?)`, `inTerritory`, `marketMatches`,
  `territory`, `worst`, `isoDate`, status constants (`ALLOWED`, ...).
- `normaliseConfig(config)`: upper-cases country codes, lower-cases regions, throws
  `ConfigError` for an invalid code.

### Regions (`regions.ts`)
`lookup`, `regionCountry`, `isKnownRegion`, `describe`, `countryName`, `expand`, `regionsIn`,
`regionTable`, `EU_MEMBERS`, `EEA_MEMBERS`, `COUNTRY_NAMES`, `LOCAL`, `UNKNOWN_LOCATION`.

### Clocks (`clocks.ts`)
- `computeBreachClocks({ discoveredAt, packs, timeZone?, hijriTimeZone?, today? })`: one clock per
  law and audience (regulator, then individuals). `packs` takes pack objects or ids.
- `breachClocks(pack, discoveredAt, options)`, `clocksForResolution(section, discoveredAt, options)`.
- Each `BreachClock` has `pack_id`, `law`, `audience`, `hours`, `deadline_utc`, `rule`,
  `article`, `verified`, `condition`, `source`, `note?`, `deadline_label?`,
  `deadline_local` (`iso`, `utc_offset`, `label` in the chosen IANA zone, default `UTC`) and
  `deadline_umm_al_qura` (`iso`, `year`, `month`, `day`, English and Arabic month names,
  `label`, `gregorian`, `cross_checked`) for the calendar day in `hijriTimeZone`
  (default `Asia/Riyadh`).
- Saudi PDPL clocks also carry `deadline_gregorian` and `deadline_hijri`, the exact labels of
  the Python log sampler.
- A law without a fixed number of hours (UAE PDPL; individual notices under GDPR, UK GDPR,
  PDPL, DPDP; the California AG sample notice) gets `deadline_utc: null` and
  `deadline_label: "per pack, see skill"`; its `rule` quotes the pack.
- Deadlines are exact elapsed hours from `discoveredAt` (UTC arithmetic), so daylight saving
  changes move the local wall-clock time, never the deadline.
- `discoveredAt` must carry `Z` or a UTC offset; ambiguous local times are rejected.
- Helpers: `clockState(clock, now)` (T-24 h and T-6 h bands), `earliestClock`, `parseInstant`,
  `formatUtc`, `localDateTime`, `ummAlQura`, `ummAlQuraFromGregorian`,
  `UMM_AL_QURA_CROSS_CHECKED`, `PER_PACK`.

### Validators (`validators.ts`)
`isValidSaudiId`, `saudiIdKind`, `saudiIdCheckDigit`, `saudiMoiNumberKind`, `isValidSaIban`,
`saIbanCheckDigits`, `ibanCountry`, `ibanCheckDigits`, `normalizeSaMobile`, `isValidAadhaar`,
`verhoeffCheckDigit`, `isValidNino`, `isValidSsn`, `isValidEmiratesId`, `luhnCheckDigit`,
`isValidPan`, `panHolderType`, `IBAN_LENGTHS`, `SA_MOI_KINDS`, `PAN_HOLDER_TYPES`.

## Running the tests

```bash
cd engine
npm install
npx tsc --noEmit
npx vitest run           # 6 files, 5310 tests
npm run build            # optional: emits dist/ (JS, .d.ts and the JSON data)
```

Regenerate the golden fixtures (reads the Amanah source, never writes to it):

```bash
PYTHONPATH=$AMANAH_DIR/scanner:/path/to/hijridate \
  python3 -B fixtures/gen_fixtures.py
```

`hijridate` (MIT) is the Umm al-Qura library Amanah's log sampler uses. It is optional: without
it, `fixtures/hijri.json` is left as it is and the Hijri labels in `clocks.json` are omitted
(the clock golden test then fails its "fixtures include the Hijri labels" check).

### What the golden tests cover
Fixtures are produced by calling the real Python functions:

| Fixture | Source | Cases |
|---|---|---|
| `regions.json` | `regions.py`: every region in the table plus zones, AZs, free-text words, whitespace and non-ASCII variants, prototype-like keys | 1,071 |
| `packs.json` | `jurisdictions/__init__.py` | 44 |
| `jurisdiction.json` | `in_territory`, `assess`, `_market_matches` for every pack and 32 location codes; `in_force_status` on 8 dates; `worst`; 1,240 `remediation` calls; 346 `resolve` scenarios (13 hand-written, each on two dates, plus 320 seeded random ones over markets, controllers, deploy regions, deployments and destinations), each also checking `summary_line` and the mutated destinations; `normalise` | 2,227 |
| `validators.json` | every validator: generated valid samples, mutated invalid ones, spacing, case, Arabic-Indic and other Unicode digits, error cases | 1,828 |
| `clocks.json` | `clocks()` in `scripts/log_sampler.py` for every pack, 8 discovery times, 2 dates | 96 |
| `hijri.json` | `hijridate`: every day 1995 to 2040, plus every 13th day 1924 to 2077 | 19,817 days |

`test/clocks.test.ts` adds unit tests: 72 h regulator clocks (SA, EU, UK, IN), the 720 h
California individual notice, UAE with no fixed hours, US and EU daylight saving changes, a
deadline inside a skipped hour, +05:30, +05:45, +13:45 and -03:30 offsets, leap day, year end,
fractional seconds, offset inputs, invalid inputs, the Hijri day boundary, Hijri formatting,
clock states and the strategy demo scenario.

## Data provenance

The JSON files in `src/packs/` and `src/regions.json` are byte-identical copies of
`amanah/scanner/amanah_scan/jurisdictions/*.json` and `amanah_scan/regions.json` (October 2026
research). Every legal claim in a pack has a `source` URL and a `verified` flag; unverified
claims carry a `note`. Re-check every `verified: false` claim, and anything that may have changed
since October 2026 (for example India DPDP commencement), before relying on it.

| Pack | Law | Breach clock in the pack | Claims verified / unverified | Unverified claims | Primary sources |
|---|---|---|---|---|---|
| `sa-pdpl` | Saudi PDPL | regulator 72 h (verified); individuals: without undue delay | 18 / 4 | adequacy list, restricted destinations, 2 identifier entries | [PDPL](https://sdaia.gov.sa/en/SDAIA/about/Documents/PersonalDataProtectionLaw.pdf), [Implementing Regulation](https://sdaia.gov.sa/en/SDAIA/about/Documents/ImplementingRegulationPersonalDataProtectionLaw.pdf), [Transfer Regulation](https://sdaia.gov.sa/Documents/RegulationonPersonalDataEN.pdf), [Breach guide](https://sdaia.gov.sa/en/SDAIA/about/Documents/PersonalDataBreachIncidents.pdf) |
| `eu-gdpr` | EU GDPR | regulator 72 h (verified); individuals: without undue delay | 21 / 1 | 1 identifier entry | [GDPR (EUR-Lex)](https://eur-lex.europa.eu/eli/reg/2016/679/oj), [Adequacy decisions](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en), [EDPB Guidelines 3/2018](https://www.edpb.europa.eu/sites/default/files/files/file1/edpb_guidelines_3_2018_territorial_scope_after_public_consultation_en_1.pdf) |
| `uk-gdpr` | UK GDPR | regulator 72 h (verified); individuals: without undue delay | 19 / 2 | processing-in-territory trigger, restricted destinations | [UK GDPR](https://www.legislation.gov.uk/eur/2016/679/contents), [DPA 2018](https://www.legislation.gov.uk/ukpga/2018/12/contents), [DUAA 2025](https://www.legislation.gov.uk/ukpga/2025/18/contents) |
| `in-dpdp` | India DPDP | regulator 72 h (verified; not in force until about 13 May 2027); individuals: without delay | 14 / 4 | restricted destinations, commencement dates of later stages | [DPDP Act](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf), [DPDP Rules](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf), [G.S.R. 843(E)](https://www.meity.gov.in/static/uploads/2025/11/c56ceae6c383460ca69577428d36828b.pdf) |
| `ae-pdpl` | UAE PDPL | no fixed hours (Executive Regulations) for regulator and individuals | 17 / 6 | adequacy, restricted destinations, 2 identifier entries, 2 caveats | [Decree-Law 45/2021](https://uaelegislation.gov.ae/en/legislations/1972) |
| `us-ca-ccpa` | CCPA/CPRA | individuals 720 h (30 calendar days, verified); AG sample copy within 15 days of consumer notice (no fixed hours from discovery) | 11 / 1 | processing-in-territory trigger | [Civ. Code §1798.82](https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.82), [CCPA statute](https://cppa.ca.gov/pdf/20260101_ccpa_statute.pdf), [AG breach reporting](https://oag.ca.gov/privacy/databreach/reporting) |

Each pack's full `sources` list is in its JSON file. `regions.json` (as of 2026-10) cites the
[GCP regions](https://cloud.google.com/compute/docs/regions-zones),
[GCP storage locations](https://cloud.google.com/storage/docs/locations),
[AWS regions](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html)
and [Azure regions](https://learn.microsoft.com/en-us/azure/reliability/regions-list) pages.

The Umm al-Qura dates come from the runtime's `Intl` calendar `islamic-umalqura` (ICU); the
English and Arabic month names are those of the `hijridate` library, so labels match Amanah.

## Known differences / follow-ups

Behaviour matches the Python engine on every golden fixture. Points to know:

1. **Umm al-Qura outside 1420 to 1450 AH.** Node 22's ICU (78.3) and `hijridate` agree on every
   day from 1999-04-17 to 2029-05-13 (1 Muharram 1420 to the end of 1450 AH), which covers any
   realistic breach deadline today. Outside that range the two tables differ by one day on
   some dates (about 40% of days in 2030 to 2038). `UmmAlQuraDate.cross_checked` is false
   there. Python's `hijridate` stops at 1500 AH; ICU continues. If exact parity beyond 2029
   matters, embed the `hijridate` month-start table (MIT) instead of using `Intl`. The Forge
   runtime's ICU version should be checked once (`process.versions.icu`).
2. **Fixed in the port: Unicode digits.** Python's `\d` and `int()` accept any Unicode decimal
   digit, which let `"٩٠٠-12-3456"` pass the SSN 900-999 area rule, left non-ASCII digits in
   normalised phone numbers and let the PAN `0000` rule be bypassed, while an all-Arabic-digit
   Saudi ID was rejected. Here every validator first folds Arabic-Indic (٠-٩) and Extended
   Arabic-Indic (۰-۹) digits to ASCII with `foldArabicDigits()`, then accepts only 0-9; digits
   from other scripts fail. Expected outputs for those inputs come from
   `fixtures/gen_folded_validators.py` (the Python validators run on the folded input) in
   `fixtures/validators_folded.json`. Follow-up: apply the same rule in the Python engine.
3. **Fixed in the port: local deployments.** Python lists a deployment in region `local`
   (country `LOCAL`) as a transfer (`SA -> LOCAL: needs-mechanism`) although `LOCAL`
   destinations are skipped. `resolve()` now skips `LOCAL` deployments too; the golden test
   drops those entries from the Python output before comparing. Follow-up: fix in Python.
4. **Changed in the port: commencement is judged on the discovery date.** `breachClocks()` and
   `computeBreachClocks()` decide "not yet fully in force" on the UTC date of discovery unless
   `options.today` is passed (the Python log sampler used today's date). The engine uses the
   latest possible commencement date in a pack (India DPDP: 14 May 2027, "on or about" 13 May).
   `resolve()` keeps its `today` option (default: the runtime's date); the Forge app passes the
   discovery date.
5. **Unicode database version.** Python 3.13 uses Unicode 15.1, Node 22 a newer version. Both
   give identical `\w`, `\d` and whitespace classes on every character assigned in 15.1 (checked
   exhaustively); only characters added later can differ.
6. **API shape.** Function names are camelCase; `resolve()` takes an options object instead of
   positional `config_source`, `packs` and `today`; `parseInstant` rejects times without an
   offset. Data keys are unchanged.
7. **Not ported:** the YAML parser and repository scanner (`config.parse`, `scanner.py`,
   `detectors.py`, `reports.py`); Forge supplies configuration and data-map records directly.
