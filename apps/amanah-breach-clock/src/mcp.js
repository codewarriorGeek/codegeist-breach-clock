/**
 * Pure logic behind the MCP tools (rovo:mcp). External agents, such as a developer's coding
 * agent, call these through Atlassian's MCP gateway to ask privacy questions before code ships
 * and to hand work to the privacy team in Jira. Every answer comes from the engine and the
 * site's Data Map; the tools never decide anything a person should decide (no drafting, no
 * confirming, no marking notified).
 */
import {
  DISCLAIMER, countryName, isKnownRegion, regionCountry, resolve,
} from "@amanah/engine";
import { explainWhy, regulatorShort } from "./core.js";

const STATUS_WORDS = {
  allowed: "ALLOWED",
  "needs-mechanism": "NEEDS A TRANSFER MECHANISM",
  unknown: "UNKNOWN (treat as a cross-border transfer)",
  restricted: "RESTRICTED",
};

function list(text) {
  return String(text || "").split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
}

function norm(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Where data is: Data Map systems by name or id, or bare cloud regions. Returns
 * [{ name, region, categories }]; throws a readable error for anything unknown.
 */
export function resolveSources(settings, text) {
  const out = [];
  for (const item of list(text)) {
    const sys = settings.systems.find((s) => norm(s.id) === norm(item) || norm(s.name) === norm(item)
      || norm(s.name.replace(/\s*\(.*\)\s*$/, "")) === norm(item));
    if (sys) out.push({ name: sys.name, region: sys.region, categories: sys.categories || [] });
    else if (isKnownRegion(item)) out.push({ name: item, region: item, categories: [] });
    else {
      const names = settings.systems.map((s) => s.name).join(", ") || "none yet";
      throw new Error(`"${item}" is not a system in the Data Map or a known cloud region. Data Map systems: ${names}.`);
    }
  }
  return out;
}

/** A destination: a cloud region (us-east-1) or a two-letter country code (US). */
export function resolveDestination(text) {
  const value = String(text || "").trim();
  if (!value) throw new Error("Say where the data would go: a cloud region such as us-east-1, or a country code such as US.");
  if (isKnownRegion(value)) return { region: value, country: regionCountry(value), label: value };
  if (/^[A-Za-z]{2}$/.test(value)) {
    const country = value.toUpperCase();
    return { region: "", country, label: countryName(country) };
  }
  throw new Error(`"${value}" is not a known cloud region or a two-letter country code.`);
}

function deploymentsFor(sources) {
  return sources.map((s, i) => ({
    region: s.region, country: regionCountry(s.region), system: s.name,
    evidence: { file: "data-map", line: i + 1 },
  }));
}

function configFor(settings) {
  return { markets: settings.markets, controller_country: settings.controllerCountry };
}

/**
 * Can personal data move from `from` (systems or regions) to `to` (region or country)?
 * Returns { status, text } where status is the worst status across the laws in scope.
 */
export function checkDataTransfer(settings, { from, to, purpose, personalData = true, pseudonymised = false }) {
  const sources = resolveSources(settings, from);
  if (sources.length === 0) throw new Error("Say where the data is now: Data Map system names or cloud regions.");
  const dest = resolveDestination(to);
  const what = String(purpose || "the new data flow").trim().slice(0, 200) || "the new data flow";
  const destination = {
    file: what, line: 1, kind: "service", url: "", region: dest.region, country: dest.country,
    personal_data: Boolean(personalData), pseudonymised: Boolean(pseudonymised), test_file: false,
  };
  const lines = [`**Transfer check:** ${what}`,
    `From: ${sources.map((s) => `${s.name} (${s.region}, ${countryName(regionCountry(s.region))})`).join("; ")}`,
    `To: ${dest.label} (${countryName(dest.country)})`,
    `Personal data: ${personalData ? "yes" : "no"}${pseudonymised ? ", pseudonymised" : ""}`];
  if (!personalData) {
    lines.push("", "**Result: ALLOWED.** No personal data is sent, so the cross-border rules of these privacy laws do not apply to this flow. Check again if personal data is added later.");
    return { status: "allowed", text: [...lines, "", DISCLAIMER].join("\n") };
  }
  const resolution = resolve(configFor(settings), deploymentsFor(sources), [destination]);
  const transfer = destination.transfer;
  if (!transfer) {
    lines.push("", "**Result: ALLOWED.** No transfer assessment is needed for this flow (no personal data leaves its jurisdiction).");
    return { status: "allowed", text: [...lines, "", DISCLAIMER].join("\n") };
  }
  lines.push("", `**Result: ${STATUS_WORDS[transfer.status] || transfer.status}**`, "");
  for (const a of transfer.assessments) {
    lines.push(`- ${a.law || "No law determined"}: ${STATUS_WORDS[a.status] || a.status}. ${a.reason}${a.verified ? "" : " (not yet verified against the official text)"}`);
  }
  if (transfer.remediation.length) {
    lines.push("", "**Fixes, least disruptive first:**");
    transfer.remediation.forEach((r, i) => lines.push(`${i + 1}. ${shortAction(r.action)}${r.note ? ` (${r.note})` : ""}`));
  }
  const laws = resolution.applicable_packs.map((p) => p.short_name).join(", ");
  lines.push("", `Laws in scope for this data: ${laws || "none with the current settings"}.`);
  if (transfer.status !== "allowed") {
    lines.push("Next step: ask the privacy team before shipping (open_privacy_review creates a Jira ticket for them).");
  }
  lines.push("", DISCLAIMER);
  return { status: transfer.status, text: lines.join("\n") };
}

/** "Document a X transfer mechanism: a; b; c; d; e" keeps the first three and counts the rest. */
function shortAction(action) {
  const m = /^(Document a .+? transfer mechanism): (.+)$/.exec(action);
  if (!m) return action;
  const items = m[2].split("; ");
  return items.length <= 3 ? action : `${m[1]}, for example: ${items.slice(0, 3).join("; ")} (and ${items.length - 3} more)`;
}

function whyText(pack) {
  return pack.why.map(explainWhy).map((w) => (w.effect ? `${w.cause}; ${w.effect} (${w.cite})` : w.cause)).join("; ");
}

/** Which laws apply to one or more systems or regions, why, and the breach deadlines they set. */
export function lawsForSystem(settings, { system }) {
  const sources = resolveSources(settings, system);
  if (sources.length === 0) throw new Error("Name a Data Map system or a cloud region.");
  const resolution = resolve(configFor(settings), deploymentsFor(sources), []);
  const lines = [`**Laws for ${sources.map((s) => `${s.name} (${s.region})`).join(", ")}**`, ""];
  if (resolution.applicable_packs.length === 0) lines.push("No privacy law is in scope with the current settings.");
  for (const p of resolution.applicable_packs) {
    lines.push(`- **${p.short_name}**, regulator: ${regulatorShort(p).name}. Why: ${whyText(p)}. Breach notice to the regulator: ${p.breach_notification_to_regulator || "no fixed hours"}`);
  }
  const categories = [...new Set(sources.flatMap((s) => s.categories))];
  if (categories.length) lines.push("", `Data categories held: ${categories.join(", ")}.`);
  lines.push("", DISCLAIMER);
  return lines.join("\n");
}

/** The Data Map as text. */
export function dataMapText(settings) {
  if (settings.systems.length === 0) return "The Data Map is empty. A Jira admin adds systems in Apps > Amanah Breach Clock.";
  const lines = [`**Data Map** (markets: ${settings.markets.join(", ") || "none"}; controller in ${settings.controllerCountry || "not set"})`, ""];
  for (const s of settings.systems) {
    lines.push(`- ${s.name}: ${s.region} (${countryName(regionCountry(s.region))}); ${s.categories.join(", ") || "no categories listed"}`);
  }
  return lines.join("\n");
}

function adf(paragraphs) {
  return {
    type: "doc", version: 1,
    content: paragraphs.filter(Boolean).map((p) => ({ type: "paragraph", content: [{ type: "text", text: p }] })),
  };
}

/** Fields for a privacy review ticket: the question, who asked, and the engine's answer. */
export function privacyReviewFields({ summary, details, check }) {
  const title = `Privacy review: ${String(summary || "").trim()}`.slice(0, 250);
  return {
    summary: title,
    description: adf([
      "Opened through the Breach Clock MCP tools so the privacy team can decide before this ships.",
      String(details || "").trim().slice(0, 5000) || null,
      check ? `Breach Clock transfer check:\n${check.text.replace(/\*\*/g, "")}` : null,
    ]),
  };
}

/** Fields for a reported incident; the incident label makes the existing trigger start the clock. */
export function incidentFields(settings, { summary, details }) {
  const text = String(summary || "").trim();
  if (!text) throw new Error("Give the incident a short summary.");
  return {
    summary: text.slice(0, 250),
    labels: [settings.incidentLabel],
    description: adf([
      String(details || "").trim().slice(0, 5000) || null,
      `Reported through the Breach Clock MCP tools. The "${settings.incidentLabel}" label starts the breach clock; a person confirms the facts in Jira.`,
    ]),
  };
}
