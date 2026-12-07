/**
 * The Breach Clock agent: an A2A executor that Jira calls when someone assigns an incident to
 * the agent, @mentions it, moves the incident through a workflow step the agent is attached
 * to, or runs it from Automation.
 *
 * What it does, step by step (each step is streamed to the Jira agent session):
 *  1. Reads the issue as the invoking user (so it only works on issues they can open) and the
 *     Breach Clock settings and incident record from Forge storage.
 *  2. Starts the clock fail-safe if none is running, like the incident-label trigger does.
 *  3. Shows which laws apply and why (engine output, with articles and sources).
 *  4. If a person has not confirmed the facts yet, pauses (input-required) and asks for the
 *     affected systems and the time of awareness. The reply is parsed by fixed rules.
 *  5. Shows every notification deadline, drafts the regulator notices as unpublished
 *     Confluence drafts (if a space is set), posts one Jira comment for the team, and ends.
 *
 * Every legal outcome comes from the deterministic engine. No language model runs here, so
 * text in a ticket cannot steer the agent. Task state lives in memory only.
 */
import { AgentEvent } from "@a2a-js/sdk/server";
import { Role, TaskState } from "@a2a-js/sdk";
import {
  DEFAULT_SETTINGS, assessIncident, autoIncident, normaliseSettings, utcToZoned,
} from "../../amanah-breach-clock/src/core.js";
import { buildNotice, countToComplete } from "../../amanah-breach-clock/src/notice.js";
import NOTICE_CONTENTS from "../../amanah-breach-clock/src/notice-contents.json" with { type: "json" };
import { atlassianClient } from "./atlassian.js";
import { parseReply, suggestSystems } from "../../amanah-breach-clock/src/reply.js";
import {
  clocksMarkdown, commentAdf, confirmPrompt, lawsMarkdown, nextClock, summaryLines,
} from "../../amanah-breach-clock/src/text.js";

const MAX_DRAFTS = 3;
const MAX_TRIES = 3;
const SESSION_TTL_MS = 24 * 3_600_000;

function textPart(text) {
  return { content: { $case: "text", value: text }, filename: "", mediaType: "text/markdown", metadata: {} };
}

function agentMessage(taskId, contextId, text) {
  return {
    role: Role.ROLE_AGENT, parts: [textPart(text)], messageId: crypto.randomUUID(),
    taskId, contextId, metadata: {}, extensions: [], referenceTaskIds: [],
  };
}

/** Text and data parts of the user's message, in either wire shape. */
export function readParts(message) {
  const texts = [];
  let data = null;
  for (const part of message?.parts || []) {
    const c = part?.content;
    const t = part?.text ?? (c?.$case === "text" ? c.value : undefined);
    if (typeof t === "string") texts.push(t);
    const d = part?.data ?? (c?.$case === "data" ? c.value : undefined);
    if (d && typeof d === "object" && !data) data = d;
  }
  return { text: texts.join("\n"), data: data || {} };
}

/** Publishes the task's events in the order the A2A server requires (task first). */
function publisher(bus, { taskId, contextId, task }) {
  let started = false;
  const status = (state, text) => ({
    state, message: text ? agentMessage(taskId, contextId, text) : undefined, timestamp: new Date().toISOString(),
  });
  return {
    status(state, text) {
      if (!started) {
        started = true;
        bus.publish(AgentEvent.task({
          ...(task || { id: taskId, contextId, artifacts: [], history: [], metadata: {} }),
          id: taskId, contextId, status: status(state, text),
        }));
      } else {
        bus.publish(AgentEvent.statusUpdate({ taskId, contextId, status: status(state, text), metadata: {} }));
      }
    },
    artifact(artifactId, name, text) {
      bus.publish(AgentEvent.artifactUpdate({
        taskId, contextId, append: false, lastChunk: true, metadata: {},
        artifact: { artifactId, name, description: "", parts: [textPart(text)], metadata: {}, extensions: [] },
      }));
    },
  };
}

/**
 * @param o.log         (record) => void, never given issue text or tokens
 * @param o.fetchImpl   fetch, injectable for tests
 * @param o.now         () => Date, injectable for tests
 */
export function createBreachAgent({ log = () => {}, fetchImpl = fetch, now = () => new Date() } = {}) {
  const sessions = new Map();
  const sweep = setInterval(() => {
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const [id, s] of sessions) if (s.at < cutoff) sessions.delete(id);
  }, 3_600_000);
  sweep.unref?.();

  async function loadState(client, issueId) {
    const saved = await client.kvsGet("settings");
    const settings = saved ? normaliseSettings(saved) : { ...DEFAULT_SETTINGS };
    const incident = await client.kvsGet(`incident:${issueId}`);
    return { settings, incident };
  }

  async function draftNotices({ client, settings, incident, view, issue, out }) {
    if (!settings.noticeSpaceKey) {
      return { drafts: [], note: "No Confluence space is set for notice drafts in the Breach Clock settings, so no drafts were created." };
    }
    const wanted = view.clocks.filter((c) => c.audience === "regulator" && c.deadlineUtc && c.state !== "notified"
      && !(incident.drafts || {})[`${c.packId}:${c.audience}`] && NOTICE_CONTENTS[c.packId]?.[c.audience]);
    if (wanted.length === 0) return { drafts: [], note: null };
    let spaceId;
    try {
      spaceId = await client.confluenceSpaceId(settings.noticeSpaceKey);
    } catch (e) {
      return { drafts: [], note: `No drafts were created: ${e.message}.` };
    }
    const drafts = [];
    const records = {};
    for (const clock of wanted.slice(0, MAX_DRAFTS)) {
      out.status(TaskState.TASK_STATE_WORKING, `Drafting the ${clock.law} ${clock.article} notice to the regulator in Confluence.`);
      const { title, body } = buildNotice({ view, clock, contents: NOTICE_CONTENTS[clock.packId][clock.audience],
        settings, incident, issue, now: now() });
      try {
        const page = await client.confluenceDraft(spaceId, title, body);
        const toComplete = countToComplete(body);
        drafts.push({ title, url: page.url, toComplete });
        records[`${clock.packId}:${clock.audience}`] = { pageId: page.id, title, url: page.url, by: "agent", at: now().toISOString() };
      } catch (e) {
        return { drafts, records, note: `Drafting stopped: ${e.message}.` };
      }
    }
    const more = wanted.length - drafts.length;
    return { drafts, records, note: more > 0 ? `${more} more notice${more > 1 ? "s" : ""} can be drafted from the Breach Clock panel.` : null };
  }

  /** Steps 5: clocks, drafts, comment, done. */
  async function finish({ client, session, out, settings, incident, confirmedNow }) {
    const issue = session.issue;
    let view = assessIncident(settings, incident, now());
    out.artifact("breach-clocks", "Notification deadlines", `**${issue.key}: notification deadlines**\n\n${clocksMarkdown(view)}\n\n_${view.disclaimer}_`);

    let drafts = [];
    let note = null;
    if (incident.personalData && session.canEdit) {
      const r = await draftNotices({ client, settings, incident, view, issue, out });
      drafts = r.drafts;
      note = r.note;
      if (r.records && Object.keys(r.records).length) {
        const fresh = (await client.kvsGet(`incident:${issue.id}`)) || incident;
        incident = { ...fresh, drafts: { ...(fresh.drafts || {}), ...r.records } };
        await client.kvsSet(`incident:${issue.id}`, incident);
        view = assessIncident(settings, incident, now());
      }
    } else if (incident.personalData) {
      note = "You cannot edit this issue, so no notice drafts were created.";
    }

    out.status(TaskState.TASK_STATE_WORKING, "Posting a summary comment on the issue for the team.");
    const lines = summaryLines({ issueKey: issue.key, view, incident, drafts, draftNote: note, confirmedNow });
    let commented = true;
    try {
      await client.comment(issue.id, commentAdf(lines, session.invoker));
    } catch (e) {
      commented = false;
      log({ event: "comment-failed", taskId: session.taskId, status: e.status });
    }

    const n = nextClock(view);
    const done = [
      n ? `**Next deadline: ${n.deadlineLocal}**, ${n.law} ${n.article} notice to the ${n.audience === "regulator" ? "regulator" : "individuals"} (${n.remaining || n.state}).`
        : incident.personalData ? "No fixed-hour deadline is open." : "No personal data is involved, so no clock runs.",
      ...drafts.map((d) => `- Draft for review: [${d.title}](${d.url}), ${d.toComplete} items to complete.`),
      note ? `_${note}_` : null,
      commented ? "I posted a summary comment on the issue for the team." : "I could not post the summary comment on the issue.",
      "Nothing was sent to any regulator or person.",
    ].filter(Boolean).join("\n\n");
    out.status(TaskState.TASK_STATE_COMPLETED, done);
    sessions.delete(session.taskId);
    log({ event: "completed", taskId: session.taskId, drafts: drafts.length, commented });
  }

  async function start({ requestContext, out, forge }) {
    const { taskId, contextId } = requestContext;
    const { data } = readParts(requestContext.userMessage);
    const issueId = data.issue?.id;
    log({ event: "start", taskId, invocationType: data.invocationType || null, hasIssue: Boolean(issueId) });
    if (!issueId) {
      out.status(TaskState.TASK_STATE_COMPLETED, "I work on incident issues. Assign an incident to me, mention me in a comment on it, or move it to the step your team attached me to.");
      return;
    }
    out.status(TaskState.TASK_STATE_WORKING, `Reading ${data.issue.fields?.key || "the issue"} and the Breach Clock settings.`);
    const client = atlassianClient({ ...forge, fetchImpl });
    const issue = await client.issueAsUser(issueId);
    const { settings, incident: stored } = await loadState(client, issue.id);
    if (settings.systems.length === 0 && settings.markets.length === 0) {
      out.status(TaskState.TASK_STATE_COMPLETED, "Breach Clock is not set up on this site yet. A Jira admin opens **Apps > Amanah Breach Clock**, picks the markets and adds the Data Map (or loads the demo).");
      return;
    }
    const canEdit = await client.canEdit(issue.key);
    const session = { taskId, contextId, cloudId: forge.cloudId, invoker: forge.principal || data.userAccountId || null,
      issue, canEdit, tries: 0, at: Date.now() };

    let incident = stored;
    if (!incident) {
      incident = { ...autoIncident(issue.created, now()), startedVia: "agent" };
      if (canEdit) {
        await client.kvsSet(`incident:${issue.id}`, incident);
        out.status(TaskState.TASK_STATE_WORKING, `No clock was running on ${issue.key}, so I started one fail-safe, counted from when the issue was created.`);
      }
    }
    const view = assessIncident(settings, incident, now());
    out.artifact("laws", "Laws in scope", `${lawsMarkdown(view)}\n\n`);

    if (incident.personalData && !incident.confirmed && canEdit) {
      const text = `${data.issue.fields?.summary || issue.summary}\n${data.issue.fields?.description || ""}`;
      const suggestion = incident.systemIds?.length
        ? settings.systems.filter((s) => incident.systemIds.includes(s.id)).map((s) => ({ id: s.id, name: s.name, matched: "already ticked" }))
        : suggestSystems(settings.systems, text);
      session.suggestion = suggestion;
      sessions.set(taskId, session);
      const aware = utcToZoned(incident.awareAt, settings.timeZone);
      const proposed = { ...incident, systemIds: suggestion.map((s) => s.id) };
      out.status(TaskState.TASK_STATE_INPUT_REQUIRED, confirmPrompt({ settings, incident: proposed,
        view: assessIncident(settings, proposed, now()), suggestion, awareLocal: `${aware.date} ${aware.time} ${settings.timeZone}` }));
      log({ event: "input-required", taskId, suggested: suggestion.length });
      return;
    }
    await finish({ client, session, out, settings, incident, confirmedNow: false });
  }

  async function resume({ requestContext, out, forge, session }) {
    const { taskId } = requestContext;
    if (session.cloudId !== forge.cloudId || (session.invoker && forge.principal && session.invoker !== forge.principal)) {
      out.status(TaskState.TASK_STATE_REJECTED, "This task belongs to another user or site.");
      return;
    }
    out.status(TaskState.TASK_STATE_WORKING, "Reading your answer.");
    const client = atlassianClient({ ...forge, fetchImpl });
    const { settings, incident: stored } = await loadState(client, session.issue.id);
    const { text } = readParts(requestContext.userMessage);
    const answer = parseReply(text, { systems: settings.systems, timeZone: settings.timeZone, now: now() });
    log({ event: "reply", taskId, kind: answer.kind });

    if (answer.kind === "cancel") {
      out.status(TaskState.TASK_STATE_COMPLETED, "Stopped. The clock keeps running with the fail-safe facts. Confirm them later in the Breach Clock panel on the issue, or run me again.");
      sessions.delete(taskId);
      return;
    }
    if (answer.kind === "invalid") {
      session.tries += 1;
      if (session.tries >= MAX_TRIES) {
        out.status(TaskState.TASK_STATE_COMPLETED, `${answer.reason} I stopped after ${MAX_TRIES} tries. Confirm the facts in the Breach Clock panel on the issue instead.`);
        sessions.delete(taskId);
        return;
      }
      out.status(TaskState.TASK_STATE_INPUT_REQUIRED, `${answer.reason} Reply \`confirm\`, the system numbers such as \`1, 3\`, \`aware 2026-12-05 14:30\`, \`no personal data\` or \`cancel\`.`);
      return;
    }
    if (!(await client.canEdit(session.issue.key))) {
      out.status(TaskState.TASK_STATE_FAILED, "You need permission to edit this issue to confirm its Breach Clock.");
      sessions.delete(taskId);
      return;
    }
    const base = stored || autoIncident(session.issue.created, now());
    const awareAt = answer.awareAt || base.awareAt;
    const incident = {
      ...base,
      personalData: answer.personalData,
      systemIds: answer.systemIds ?? session.suggestion.map((s) => s.id),
      awareAt,
      confirmed: true,
      confirmedBy: forge.principal || session.invoker,
      confirmedAt: now().toISOString(),
      confirmedVia: "agent",
    };
    if (base.reminded && base.awareAt !== awareAt) delete incident.reminded;
    await client.kvsSet(`incident:${session.issue.id}`, incident);
    out.status(TaskState.TASK_STATE_WORKING, incident.personalData
      ? `Saved. Affected systems: ${settings.systems.filter((s) => incident.systemIds.includes(s.id)).map((s) => s.name).join(", ") || "none from the Data Map"}. Recalculating the clocks.`
      : "Saved: no personal data is involved.");
    const view = assessIncident(settings, incident, now());
    out.artifact("laws", "Laws in scope", `${lawsMarkdown(view)}\n\n`);
    await finish({ client, session: { ...session, canEdit: true }, out, settings, incident, confirmedNow: true });
  }

  return {
    async execute(requestContext, bus) {
      const out = publisher(bus, requestContext);
      const forge = requestContext.context?.user?.forge;
      if (!forge) {
        out.status(TaskState.TASK_STATE_REJECTED, "This request did not come through Forge.");
        return;
      }
      const session = sessions.get(requestContext.taskId);
      try {
        if (session) await resume({ requestContext, out, forge, session });
        else await start({ requestContext, out, forge });
      } catch (e) {
        sessions.delete(requestContext.taskId);
        log({ event: "failed", taskId: requestContext.taskId, status: e.status || null, error: e.name });
        out.status(TaskState.TASK_STATE_FAILED, `Breach Clock could not finish: ${e.message}`);
      }
    },
    async cancelTask(taskId, bus) {
      const session = sessions.get(taskId);
      sessions.delete(taskId);
      const contextId = session?.contextId || "";
      bus.publish(AgentEvent.statusUpdate({
        taskId, contextId, metadata: {},
        status: { state: TaskState.TASK_STATE_CANCELED, timestamp: new Date().toISOString(),
          message: agentMessage(taskId, contextId, "Canceled. Nothing else was changed.") },
      }));
    },
    sessions,
  };
}
