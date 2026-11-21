/**
 * Pure logic shared by the resolvers: settings, the demo scenario, time zone conversion
 * and the view model the issue panel renders. No Forge APIs here, so it is unit tested
 * directly (see test/core.test.js).
 *
 * Legal outcomes come only from the Amanah engine and its law packs, never from an LLM.
 */
import {
  DISCLAIMER, clockState, clocksForResolution, isKnownRegion, loadPacks, regionCountry,
  resolve,
} from "@amanah/engine";

/** Countries the settings page offers as markets and controller locations. */
export const COUNTRIES = [
  { code: "SA", name: "Saudi Arabia" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "DE", name: "Germany (EU)" },
  { code: "FR", name: "France (EU)" },
  { code: "IE", name: "Ireland (EU)" },
  { code: "NL", name: "Netherlands (EU)" },
  { code: "GB", name: "United Kingdom" },
  { code: "IN", name: "India" },
  { code: "US-CA", name: "United States (California)" },
];

/** Settings used before an admin saves any. */
export const DEFAULT_SETTINGS = {
  markets: [],
  controllerCountry: null,
  timeZone: "Asia/Riyadh",
  incidentLabel: "privacy-incident",
  systems: [],
};

/**
 * The demo scenario from the strategy (persona Layla, a Riyadh fintech). Every name is
 * fictional; regions are real cloud regions so the engine can place them.
 */
export const DEMO_SETTINGS = {
  markets: ["SA", "AE", "DE"],
  controllerCountry: "SA",
  timeZone: "Asia/Riyadh",
  incidentLabel: "privacy-incident",
  systems: [
    { id: "support-transcripts", name: "Support transcripts (S3)", region: "eu-central-1",
      categories: ["contact details", "support conversations"] },
    { id: "core-banking", name: "Core banking ledger", region: "me-central2",
      categories: ["account numbers", "transactions", "national ID"] },
    { id: "crm", name: "CRM", region: "me-central-1",
      categories: ["contact details", "marketing preferences"] },
    { id: "analytics", name: "Product analytics", region: "us-east-1",
      categories: ["device IDs", "usage events"] },
  ],
};

/** Clean and validate settings from the admin page. Throws Error with a readable message. */
export function normaliseSettings(input) {
  const s = { ...DEFAULT_SETTINGS, ...(input || {}) };
  const known = new Set(COUNTRIES.map((c) => c.code));
  const markets = [...new Set((s.markets || []).map(String))];
  for (const m of markets) {
    if (!known.has(m)) throw new Error(`Unknown market: ${m}`);
  }
  const controller = s.controllerCountry ? String(s.controllerCountry) : null;
  if (controller && !known.has(controller)) throw new Error(`Unknown controller country: ${controller}`);
  const timeZone = String(s.timeZone || "UTC");
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone });
  } catch {
    throw new Error(`Unknown time zone: ${timeZone}`);
  }
  const incidentLabel = String(s.incidentLabel || DEFAULT_SETTINGS.incidentLabel).trim();
  if (!/^[^\s,]{1,100}$/.test(incidentLabel)) {
    throw new Error("The incident label must be one word with no spaces or commas");
  }
  const ids = new Set();
  const systems = (s.systems || []).map((sys) => {
    const name = String(sys.name || "").trim();
    const region = String(sys.region || "").trim();
    if (!name) throw new Error("Every system needs a name");
    if (!isKnownRegion(region)) throw new Error(`Unknown cloud region for ${name}: ${region}`);
    let id = String(sys.id || slug(name));
    while (ids.has(id)) id += "-2";
    ids.add(id);
    const categories = (sys.categories || []).map((c) => String(c).trim()).filter(Boolean);
    return { id, name, region, categories };
  });
  return { markets, controllerCountry: controller, timeZone, incidentLabel, systems };
}

function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "system";
}

/**
 * Convert a wall-clock date and time in an IANA zone to a UTC instant.
 * `date` is "YYYY-MM-DD", `time` is "HH:mm". Uses two passes so DST edges resolve.
 */
export function zonedToUtc(date, time, timeZone) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  const t = /^(\d{2}):(\d{2})$/.exec(time || "");
  if (!m || !t) throw new Error("Enter the awareness date and time");
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  let guess = wall;
  for (let i = 0; i < 2; i += 1) guess = wall - offsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

function offsetMs(instant, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(instant).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute,
    +parts.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

const COUNTRY_NAME = Object.fromEntries(COUNTRIES.map((c) => [c.code, c.name.replace(/ \(EU\)$/, "")]));

/** Tidy engine text written for a repo config file so it reads well in Jira. */
function plain(text) {
  return String(text)
    .replace(/declared in amanah\.yml/g, "set in Breach Clock settings")
    .replace(/ \[data-map:\d+\]/g, "");
}

/**
 * The engine states each reason as "cause -> effect -> citation", for example
 * "Market SA declared in amanah.yml -> data subjects in Saudi Arabia -> Saudi PDPL Art. 2(1)".
 * Return "Market: Saudi Arabia (settings). Data subjects in Saudi Arabia. Saudi PDPL Art. 2(1)"
 * split into parts the panel can lay out. Unknown shapes pass through unchanged.
 */
export function explainWhy(text) {
  const parts = plain(text).split(" -> ");
  if (parts.length !== 3) return { cause: parts.join(", "), effect: null, cite: null };
  let cause = parts[0]
    .replace(/^Market (\S+) set in Breach Clock settings$/,
      (_, c) => `You serve ${COUNTRY_NAME[c] || c} (markets in settings)`)
    .replace(/^controller_country (\S+) set in Breach Clock settings$/,
      (_, c) => `Your controller is established in ${COUNTRY_NAME[c] || c} (settings)`)
    .replace(/^Deployed in (.+)$/, "An affected system runs in $1");
  const effect = parts[1].charAt(0).toUpperCase() + parts[1].slice(1);
  return { cause, effect, cite: parts[2] };
}

/**
 * Who to notify, in a few words. The packs hold the full legal description; for GDPR the
 * pack names the EDPB as the coordinating body, but notices go to a national authority.
 */
const REGULATOR_SHORT = {
  "eu-gdpr": { name: "Your lead or national supervisory authority (EDPB members list)",
    url: "https://www.edpb.europa.eu/about-edpb/about-edpb/members_en" },
};

export function regulatorShort(pack) {
  if (REGULATOR_SHORT[pack.id]) return REGULATOR_SHORT[pack.id];
  let name = String(pack.regulator || "");
  name = name.split(" - ")[0];
  if (name.length > 50) name = name.split(" (")[0].split(",")[0];
  return { name, url: pack.regulator_url || null };
}

function hijriLine(h, lang) {
  if (!h || !h.day) return null;
  // Wrapped in a right-to-left isolate (U+2067 ... U+2069): Jira pages are left to right, so
  // without it the day number would show on the wrong side of the Arabic text.
  return lang === "ar" ? `\u2067${h.day} ${h.month_name_ar} ${h.year} هـ\u2069`
    : `${h.day} ${h.month_name} ${h.year} AH (Umm al-Qura)`;
}

function formatRemaining(ms) {
  if (ms === null) return null;
  const abs = Math.abs(ms);
  const h = Math.floor(abs / 3_600_000);
  const m = Math.floor((abs % 3_600_000) / 60_000);
  const text = h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h ${m}m`;
  return ms < 0 ? `${text} overdue` : `${text} left`;
}

/**
 * Everything the issue panel shows for one incident.
 * @param settings normalised settings
 * @param incident { personalData, systemIds, awareAt (ISO UTC) }
 * @param now Date used for remaining time (injectable for tests)
 */
export function assessIncident(settings, incident, now = new Date()) {
  const chosen = settings.systems.filter((s) => (incident.systemIds || []).includes(s.id));
  const deployments = chosen.map((s, i) => ({
    region: s.region,
    country: regionCountry(s.region),
    evidence: { file: "data-map", line: i + 1 },
    system: s.name,
  }));
  const resolution = resolve(
    { markets: settings.markets, controller_country: settings.controllerCountry },
    deployments, [],
  );
  const inScope = new Set(resolution.applicable_packs.map((p) => p.id));
  const laws = resolution.applicable_packs.map((p) => ({
    id: p.id,
    name: p.short_name,
    regulator: regulatorShort(p).name,
    regulatorUrl: regulatorShort(p).url,
    regulatorFull: p.regulator,
    why: p.why.map(explainWhy),
    caveats: (p.caveats || []).map(plain),
  }));
  const notInScope = loadPacks().filter((p) => !inScope.has(p.id)).map((p) => ({
    id: p.id,
    name: p.short_name,
    why: "No market, controller location or affected system brings this law into scope.",
  }));

  let clocks = [];
  if (incident.personalData && incident.awareAt) {
    clocks = clocksForResolution(resolution, incident.awareAt, { timeZone: settings.timeZone })
      .map((c) => {
        const st = clockState(c, now);
        return {
          packId: c.pack_id,
          law: c.law,
          audience: c.audience,
          hours: c.hours,
          deadlineUtc: c.deadline_utc,
          deadlineLocal: c.deadline_local ? c.deadline_local.label : null,
          deadlineHijri: c.deadline_umm_al_qura ? c.deadline_umm_al_qura.label || null : null,
          hijriEn: hijriLine(c.deadline_umm_al_qura, "en"),
          hijriAr: hijriLine(c.deadline_umm_al_qura, "ar"),
          rule: c.rule,
          article: c.article,
          verified: c.verified,
          condition: c.condition,
          source: c.source,
          note: c.note || null,
          state: st.state,
          remaining: formatRemaining(st.remaining_ms),
        };
      });
    // Fixed deadlines first, soonest first; open-ended duties after them.
    clocks.sort((a, b) => {
      if (a.deadlineUtc && b.deadlineUtc) return a.deadlineUtc.localeCompare(b.deadlineUtc);
      if (a.deadlineUtc) return -1;
      if (b.deadlineUtc) return 1;
      return 0;
    });
  }
  return {
    disclaimer: DISCLAIMER,
    systems: chosen.map((s) => ({ ...s, country: regionCountry(s.region) })),
    laws,
    notInScope,
    clocks,
    assumptions: resolution.assumptions.map(plain),
  };
}

/** Wall-clock date and time of a UTC instant in a zone: { date: "YYYY-MM-DD", time: "HH:mm" }. */
export function utcToZoned(iso, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** True when the issue carries the incident label from settings (Jira labels are case sensitive). */
export function hasIncidentLabel(labels, settings) {
  return Array.isArray(labels) && labels.includes(settings.incidentLabel);
}

/**
 * The incident record started by the label trigger. Fail safe: assume personal data is
 * involved and count from issue creation (the earliest reasonable awareness time), so no
 * clock starts late. The panel asks a person to confirm or correct both.
 */
export function autoIncident(issueCreatedIso, now = new Date()) {
  const created = new Date(issueCreatedIso);
  const awareAt = Number.isNaN(created.getTime()) || created > now ? now : created;
  return {
    personalData: true,
    systemIds: [],
    awareAt: awareAt.toISOString(),
    startedBy: null,
    startedAt: now.toISOString(),
    auto: true,
    confirmed: false,
  };
}

/** Plain text of the one comment posted when clocks start automatically. */
export function startCommentText(view, settings) {
  const fixed = view.clocks.filter((c) => c.deadlineUtc);
  const lines = [`Breach Clock started automatically because this issue has the label "${settings.incidentLabel}".`];
  if (fixed.length) {
    const first = fixed[0];
    const same = fixed.filter((c) => c.deadlineUtc === first.deadlineUtc).map((c) => c.law);
    lines.push(`Earliest fixed deadline: ${first.deadlineLocal} (${same.join(", ")}, notice to the regulator).`);
  } else {
    lines.push("No law in scope sets a fixed number of hours; duties still apply without undue delay.");
  }
  lines.push(`Laws in scope: ${view.laws.map((l) => l.name).join(", ") || "none with the current settings"}.`);
  lines.push("Counted from when this issue was created. Use Breach Clock in the issue sidebar to confirm the affected systems and the time you became aware.");
  lines.push("Breach Clock never contacts a regulator. " + view.disclaimer);
  return lines.join("\n");
}
