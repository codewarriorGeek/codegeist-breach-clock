/**
 * The incident response the Breach Clock agent runs when it is assigned an incident, triggered
 * from a workflow step or asked to handle one. Two steps, so a person always confirms the facts
 * before anything is drafted:
 *
 *   start:   start the clock fail-safe if none runs, show the laws and why, and ask a person to
 *            confirm the affected systems and the time of awareness;
 *   confirm: read the person's reply by fixed rules, save the confirmed facts, recalculate,
 *            draft the regulator notices as Confluence drafts and post one team comment.
 *
 * The model in the chat only chooses which step to call and passes the person's reply word for
 * word; every law, deadline and record change is decided here and in the engine. All Atlassian
 * calls go through `io`, so this file is tested with fakes (test/respond.test.js).
 *
 * io = {
 *   issue: { id, key, summary, description, created },
 *   loadSettings(), getIncident(), setIncident(record), canEdit(),
 *   createDraft(spaceKey, title, storageBody) -> { id, url },
 *   comment(adf) -> boolean, invoker: accountId | null,
 * }
 */
import { assessIncident, autoIncident, lawsInScope, noticeTo, snapshotSystems, stampScope, utcToZoned } from "./core.js";
import { factsFingerprint, readiness, withAudit } from "./readiness.js";
import { buildNotice, countToComplete } from "./notice.js";
import NOTICE_CONTENTS from "./notice-contents.json" with { type: "json" };
import { parseReply, suggestSystems } from "./reply.js";
import { clocksMarkdown, commentAdf, confirmPrompt, lawsMarkdown, nextClock, summaryLines } from "./text.js";

const MAX_DRAFTS = 3;
const REPLY_HINT = "Reply `confirm`, the system numbers such as `1, 3`, `aware 2026-12-05 14:30`, `no personal data` or `cancel`.";
const NOT_SET_UP = "Breach Clock is not set up on this site yet. A Jira admin opens **Apps > Amanah Breach Clock**, picks the markets and adds the Data Map (or loads the demo).";

function notSetUp(settings) {
  return settings.systems.length === 0 && settings.markets.length === 0 && (settings.regimes || []).length === 0;
}

/** Step 1. Returns { text, state } where state is "input-required" | "done". */
export async function startResponse(io, { now = new Date() } = {}) {
  const settings = await io.loadSettings();
  if (notSetUp(settings)) return { text: NOT_SET_UP, state: "done" };
  const { issue } = io;
  const canEdit = await io.canEdit();
  let incident = await io.getIncident();
  const lines = [];

  if (!incident) {
    if (!canEdit) {
      return { text: `No breach clock is running on ${issue.key}, and you do not have permission to edit this issue, so I cannot start one.`, state: "done" };
    }
    incident = withAudit(stampScope(settings, { ...autoIncident(issue.created, now), startedVia: "agent" }, now), io.invoker, "Clock started by the Breach Clock agent", now);
    lines.push(`No clock was running on ${issue.key}, so I started one fail-safe, counted from when the issue was created.`);
  }
  if (!incident.personalData) {
    return { text: `${issue.key} is recorded as involving no personal data, so no notification clock runs. Change this in the Breach Clock panel on the issue if that is wrong.`, state: "done" };
  }
  const view = assessIncident(settings, incident, now);
  lines.push(lawsMarkdown(view));

  if (!canEdit) {
    lines.push(clocksMarkdown(view), "You do not have permission to edit this issue, so I cannot confirm facts or draft notices for it.");
    return { text: lines.join("\n\n"), state: "done" };
  }

  // Already ticked systems come from the view, so one recorded at an earlier confirmation and
  // since removed from the Data Map is kept on a plain "confirm".
  const suggestion = incident.confirmed || incident.systemIds?.length
    ? view.systems.map((s) => ({ id: s.id, name: s.name, matched: "already ticked" }))
    : suggestSystems(settings.systems, `${issue.summary}\n${issue.description || ""}`);
  incident = { ...incident, proposedSystemIds: suggestion.map((s) => s.id) };
  await io.setIncident(incident);

  const aware = utcToZoned(incident.awareAt, settings.timeZone);
  // The preview is computed from exactly what `confirm` would save (confirmed, proposed systems),
  // so the deadline shown is the one that survives the confirmation.
  const proposed = { ...incident, systemIds: incident.proposedSystemIds, confirmed: true };
  lines.push(confirmPrompt({ settings, incident: proposed, view: assessIncident(settings, proposed, now), suggestion,
    awareLocal: `${aware.date} ${aware.time} ${settings.timeZone}` }));
  if (incident.confirmed) lines.push("These facts were already confirmed once. Reply `confirm` to keep them and draft any notices still missing.");
  return { text: lines.join("\n\n"), state: "input-required" };
}

async function draftNotices(io, { settings, incident, view, now }) {
  if (!settings.noticeSpaceKey) {
    return { drafts: [], records: {}, note: "No Confluence space is set for notice drafts in the Breach Clock settings, so no drafts were created." };
  }
  const wanted = view.clocks.filter((c) => c.audience === "regulator" && c.deadlineUtc && c.state !== "notified"
    && !(incident.drafts || {})[`${c.packId}:${c.audience}`] && NOTICE_CONTENTS[c.packId]?.[c.audience]);
  const drafts = [];
  const records = {};
  for (const clock of wanted.slice(0, MAX_DRAFTS)) {
    const { title, body } = buildNotice({ view, clock, contents: NOTICE_CONTENTS[clock.packId][clock.audience],
      settings, incident, issue: io.issue, now });
    try {
      const page = await io.createDraft(settings.noticeSpaceKey, title, body);
      drafts.push({ title, url: page.url, toComplete: countToComplete(body) });
      records[`${clock.packId}:${clock.audience}`] = { pageId: page.id, title, url: page.url, by: io.invoker, at: now.toISOString(),
        fingerprint: factsFingerprint(incident, settings) };
    } catch (e) {
      return { drafts, records, note: `Drafting stopped: ${e.message}.` };
    }
  }
  const more = wanted.length - drafts.length;
  return { drafts, records, note: more > 0 ? `${more} more notice${more > 1 ? "s" : ""} can be drafted from the Breach Clock panel.` : null };
}

/** Step 2. `reply` is the person's reply, word for word. Returns { text, state }. */
export async function confirmResponse(io, reply, { now = new Date() } = {}) {
  const settings = await io.loadSettings();
  if (notSetUp(settings)) return { text: NOT_SET_UP, state: "done" };
  const { issue } = io;
  const stored = await io.getIncident();
  if (!stored) return { text: `No breach clock is running on ${issue.key}. Start with the first step (start-breach-response).`, state: "done" };
  if (!(await io.canEdit())) {
    return { text: "You need permission to edit this issue to confirm its Breach Clock.", state: "done" };
  }
  // Only a reply to a question this agent asked on this issue (start-breach-response stores the
  // proposal), from a known person, is applied. Text planted elsewhere cannot confirm facts.
  if (!io.invoker) return { text: "I can only take a confirmation from a signed-in person.", state: "done" };
  if (!("proposedSystemIds" in stored)) {
    return { text: `I have not asked about ${issue.key} yet. Start with the first step (start-breach-response), then reply to its question.`, state: "done" };
  }
  const answer = parseReply(reply, { systems: settings.systems, timeZone: settings.timeZone, now });
  if (answer.kind === "cancel") {
    return { text: "Stopped. The clock keeps running with the facts it has. Confirm them later in the Breach Clock panel on the issue, or ask me again.", state: "done" };
  }
  if (answer.kind === "invalid") return { text: `${answer.reason} ${REPLY_HINT}`, state: "input-required" };

  const { proposedSystemIds, ...base } = stored;
  // A bare "confirm" keeps the proposal. With an empty proposal that would record "no system
  // affected" and drop every law that applies through where a system's data is stored, so the
  // person has to say it: numbers, or "systems none".
  if (answer.personalData && answer.systemIds == null && !(proposedSystemIds || []).length
    && !(base.confirmed && base.systemIds) && settings.systems.length > 0) {
    return { text: `I could not tell from ${issue.key} which systems are affected, so I will not record "none" on a plain confirm. Reply with the system numbers (for example \`1, 3\`), or \`systems none\` if no system in the Data Map is affected. ${REPLY_HINT}`, state: "input-required" };
  }
  const awareAt = answer.awareAt || base.awareAt;
  const systemIds = answer.systemIds ?? proposedSystemIds ?? base.systemIds ?? [];
  let incident = {
    ...base,
    personalData: answer.personalData,
    systemIds,
    // The ticked systems as they are now: later Data Map edits do not change this incident.
    systemsSnapshot: snapshotSystems(settings, systemIds, base.systemsSnapshot),
    awareAt,
    confirmed: true,
    confirmedBy: io.invoker,
    confirmedAt: now.toISOString(),
    confirmedVia: "agent",
  };
  if (base.reminded && base.awareAt !== awareAt) delete incident.reminded;
  const lawsWere = Array.isArray(base.lawsSeen) ? base.lawsSeen : lawsInScope(assessIncident(settings, base, now));
  incident = stampScope(settings, incident, now);
  const lawsNote = JSON.stringify(lawsWere) !== JSON.stringify(incident.lawsSeen)
    ? `; laws in scope were ${lawsWere.join(", ") || "none"}; now ${incident.lawsSeen.join(", ") || "none"}` : "";

  let view = assessIncident(settings, incident, now);
  let drafts = [];
  let note = null;
  if (incident.personalData) {
    const r = await draftNotices(io, { settings, incident, view, now });
    drafts = r.drafts;
    note = r.note;
    if (Object.keys(r.records).length) incident = { ...incident, drafts: { ...(incident.drafts || {}), ...r.records } };
  }
  incident = withAudit(incident, io.invoker, `Facts confirmed in the agent: ${incident.systemIds.length} system(s), aware ${incident.awareAt.slice(0, 16).replace("T", " ")} UTC${incident.personalData ? "" : ", no personal data"}${drafts.length ? `; drafted ${drafts.length} notice(s)` : ""}${lawsNote}`, now);
  await io.setIncident(incident);
  // Ask the right person for every required fact still missing (subtasks), if the app can.
  let tasks = [];
  if (incident.personalData && io.createFactTasks) {
    try {
      tasks = (await io.createFactTasks()).created;
      incident = (await io.getIncident()) || incident;
    } catch (e) {
      note = [note, `Fact tasks were not created: ${e.message}`].filter(Boolean).join(" ");
    }
  }
  view = assessIncident(settings, incident, now);
  const ready = readiness({ view, incident, settings });

  const lines = summaryLines({ issueKey: issue.key, view, incident, drafts, draftNote: note, confirmedNow: true });
  if (incident.personalData) {
    // Before the closing "nothing was sent" and disclaimer lines.
    lines.splice(-2, 0,
      ...(tasks.length ? [`Asked for ${tasks.length} missing fact(s): ${tasks.map((t) => `${t.key} (${t.label})`).join(", ")}.`] : []),
      `Filing readiness: ${ready.percent}% (${ready.done} of ${ready.total} required facts).`);
  }
  const commented = await io.comment(commentAdf(lines, io.invoker));

  if (!incident.personalData) {
    return { text: `Saved: no personal data is involved in ${issue.key}, so no notification clock runs.${commented ? " I posted a comment on the issue for the team." : ""}`, state: "done" };
  }
  const n = nextClock(view);
  const names = view.systems.map((s) => s.name).join(", ") || "none from the Data Map";
  const text = [
    `**Saved.** Affected systems: ${names}. Became aware: ${incident.awareAt.replace("T", " ").slice(0, 16)} UTC.`,
    clocksMarkdown(view),
    n ? `**Next deadline: ${n.deadlineLocal}**, ${n.law} ${n.article} ${noticeTo(n)} (${n.remaining || n.state}).`
      : "No fixed-hour deadline is open.",
    ...drafts.map((d) => `- Draft for review: [${d.title}](${d.url}), ${d.toComplete} items to complete.`),
    note ? `_${note}_` : null,
    `**Filing readiness: ${ready.percent}%** (${ready.done} of ${ready.total} required facts).${ready.next ? ` Next: ${ready.next}` : ""}`,
    tasks.length ? `I asked for the missing facts in ${tasks.length} subtask(s): ${tasks.map((t) => t.key).join(", ")}. When each is answered and moved to Done, the answer goes into the notice drafts.` : null,
    commented ? "I posted a summary comment on the issue for the team." : "I could not post the summary comment on the issue.",
    "Nothing was sent to any regulator or person.",
    view.disclaimer,
  ].filter(Boolean).join("\n\n");
  return { text, state: "done" };
}
