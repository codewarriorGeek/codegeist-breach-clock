import { noticeTo } from "./core.js";
/**
 * What the agent shows in the Jira agent session and posts as a comment. Pure functions over
 * the engine's view model (assessIncident), so every law, article and deadline shown comes
 * from the engine and its cited law packs.
 */

const utcLine = (iso) => `${iso.replace("T", " ").slice(0, 16)} UTC`;

function md(text) {
  // Data from Jira or settings is shown as text, never as markdown or links.
  return String(text ?? "").replace(/([\\`*_[\]<>|#])/g, "\\$1");
}

export function lawsMarkdown(view) {
  if (view.laws.length === 0) return "**No privacy law is in scope** with the current Breach Clock settings.";
  const lines = ["**Laws in scope and why**"];
  for (const l of view.laws) {
    const why = l.why.map((w) => (w.effect ? `${w.cause}; ${w.effect} (${w.cite})` : w.cause)).join("; ");
    lines.push(`- **${md(l.name)}**, notify ${md(l.regulator)}: ${md(why)}`);
  }
  if (view.notInScope.length) lines.push(`\nNot in scope: ${view.notInScope.map((l) => md(l.name)).join(", ")}.`);
  return lines.join("\n");
}

export function clocksMarkdown(view) {
  if (view.clocks.length === 0) return "No notification clock runs for this incident.";
  const rows = ["| Notice | Due | Time left | Law |", "|---|---|---|---|"];
  for (const c of view.clocks) {
    const who = c.stageLabel ? `${c.stageLabel} (${c.recipient})` : c.audience === "regulator" ? "Regulator" : "Individuals";
    const due = c.deadlineUtc ? `${md(c.deadlineLocal)}${c.hijriEn ? ` (${md(c.hijriEn)})` : ""}` : md(c.rule);
    const left = c.state === "notified" ? "Notified" : c.state === "overdue" ? "**Overdue**" : md(c.remaining || "no fixed deadline");
    rows.push(`| ${who} | ${due} | ${left} | ${md(c.law)} ${md(c.article)} |`);
  }
  return rows.join("\n");
}

/** The soonest fixed deadline that is not yet marked notified, or null. */
export function nextClock(view) {
  return view.clocks.find((c) => c.deadlineUtc && c.state !== "notified") || null;
}

/** The question asked when the clock was started fail-safe and a person has not confirmed it. */
export function confirmPrompt({ settings, incident, view, suggestion, awareLocal }) {
  const lines = [`**Please confirm the facts before I draft any notice.** The clock is running fail-safe from **${md(awareLocal)}** (${utcLine(incident.awareAt)}).`];
  const n = nextClock(view);
  if (n) lines.push(`With these facts the earliest deadline is **${md(n.deadlineLocal)}** (${md(n.law)} ${md(n.article)}, ${md(noticeTo(n))}).`);
  if (settings.systems.length) {
    lines.push("", "Systems in your Data Map:");
    settings.systems.forEach((s, i) => {
      const hit = suggestion.find((x) => x.id === s.id);
      lines.push(`${i + 1}. ${md(s.name)} (${md(s.region)})${hit ? ` **proposed**, the issue mentions "${md(hit.matched)}"` : ""}`);
    });
  }
  lines.push("", "Reply with one line, for example:",
    `- \`confirm\` to keep ${suggestion.length ? "the proposed systems" : "no systems"} and this time`,
    "- `1, 3` to choose the affected systems by number (`systems none` for none)",
    `- \`aware 2026-12-05 14:30\` for the time you became aware (${md(settings.timeZone)} time)`,
    "- `no personal data` if no personal data is involved, or `cancel`");
  return lines.join("\n");
}

/** Lines for the Jira comment that records what the agent did (plain text, one per paragraph). */
export function summaryLines({ issueKey, view, incident, drafts, draftNote, confirmedNow }) {
  const lines = [];
  if (!incident.personalData) {
    lines.push(`Breach Clock agent: recorded for ${issueKey} that no personal data is involved, so no notification clock runs.`);
    return lines;
  }
  lines.push(`Breach Clock agent ran on ${issueKey}.${confirmedNow ? " The affected systems and the time of awareness are now confirmed." : ""}`);
  lines.push(`Became aware: ${utcLine(incident.awareAt)}. Affected systems: ${view.systems.map((s) => s.name).join(", ") || "none from the Data Map"}.`);
  lines.push(`Laws in scope: ${view.laws.map((l) => l.name).join(", ") || "none"}.`);
  for (const c of view.clocks.filter((x) => x.deadlineUtc)) {
    const state = c.state === "notified" ? "notified" : c.state === "overdue" ? "OVERDUE" : c.remaining;
    lines.push(`- ${c.law} ${c.article}, ${noticeTo(c)}: due ${c.deadlineLocal} (${state}).`);
  }
  for (const d of drafts) lines.push(`Draft for review: ${d.title} (${d.toComplete} items to complete): ${d.url}`);
  if (draftNote) lines.push(draftNote);
  lines.push("Nothing was sent to any regulator or person. A person reviews, completes and files every notice.");
  lines.push(view.disclaimer);
  return lines;
}

/** Atlassian Document Format for a comment: an optional mention, then one paragraph per line. */
export function commentAdf(lines, mentionAccountId) {
  const content = lines.map((line, i) => {
    const parts = [];
    if (i === 0 && mentionAccountId) {
      parts.push({ type: "mention", attrs: { id: mentionAccountId } }, { type: "text", text: " " });
    }
    const url = /(https:\/\/\S+)$/.exec(line);
    if (url) {
      parts.push({ type: "text", text: line.slice(0, url.index) });
      parts.push({ type: "text", text: "Open the draft", marks: [{ type: "link", attrs: { href: url[1] } }] });
    } else {
      parts.push({ type: "text", text: line });
    }
    return { type: "paragraph", content: parts.filter((p) => p.type !== "text" || p.text) };
  });
  return { type: "doc", version: 1, content };
}

/**
 * Comment property that keeps a comment internal on a Jira Service Management request, so a
 * customer who raised the request is never shown or emailed Breach Clock's notes about laws,
 * deadlines or drafts. Jira ignores it on other kinds of project.
 */
export const INTERNAL_COMMENT = [{ key: "sd.public.comment", value: { internal: true } }];
