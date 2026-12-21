/**
 * Breach Clock issue panel (UI Kit). Two states:
 *  1. Not started: ask "Personal data involved?", which systems are affected and when the
 *     organisation became aware, then start the clocks.
 *  2. Started: the laws in scope (with reasons), each notification clock with its
 *     deadline in local time, UTC and Hijri, and the laws not in scope.
 */
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box, Button, ButtonGroup, DatePicker, DynamicTable, Heading, Inline, Link, Lozenge, ProgressBar,
  SectionMessage, Spinner, Stack, Strong, Text, Textfield, TimePicker, User,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { StartForm } from "./start-form.jsx";

const STATE_LOZENGE = {
  overdue: { appearance: "removed", text: "Overdue" },
  "due-6h": { appearance: "removed", text: "Due in 6h" },
  "due-24h": { appearance: "moved", text: "Due in 24h" },
  running: { appearance: "inprogress", text: "Running" },
  "no-fixed-deadline": { appearance: "default", text: "No fixed deadline" },
  notified: { appearance: "success", text: "Filed" },
};

/** "2026-12-06 13:00" in the settings zone, for audit lines. */
function localStamp(iso, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}

function ApproveButton({ clock, approvals, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const key = `${clock.packId}:${clock.audience}`;
  const st = (approvals || {})[key];
  const act = async () => {
    setBusy(true);
    setError(null);
    try { onUpdated(await invoke("approveDraft", { packId: clock.packId, audience: clock.audience })); }
    catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <Stack>
      {st?.status === "approved" && <Inline space="space.050" alignBlock="center"><Lozenge appearance="success">Approved</Lozenge><User accountId={st.approval.by} /></Inline>}
      {st?.status === "stale" && <Lozenge appearance="moved">Approval out of date</Lozenge>}
      {st?.status !== "approved" && <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={act}>{busy ? "Approving..." : "Approve draft (second person)"}</Button>}
      {error && <Text>{error}</Text>}
    </Stack>
  );
}

function DraftButton({ clock, drafts, stale }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const existing = (drafts || {})[`${clock.packId}:${clock.audience}`];
  const make = async () => {
    setBusy(true);
    try {
      setResult(await invoke("draftNotice", { packId: clock.packId, audience: clock.audience }));
    } catch (e) {
      setResult({ error: e.message });
    } finally { setBusy(false); }
  };
  const link = result?.url || existing?.url;
  const outOfDate = !result && (stale || []).includes(`${clock.packId}:${clock.audience}`);
  return (
    <Stack>
      {link && <Link href={link} openNewTab>Open notice draft</Link>}
      {outOfDate && <Lozenge appearance="moved">Draft out of date</Lozenge>}
      {outOfDate && <Text>Facts changed after this draft. Draft again to include them.</Text>}
      {result?.toComplete !== undefined && <Text>{`${result.toComplete} items to complete`}</Text>}
      {result?.error && <Text>{result.error}</Text>}
      <Button spacing="compact" appearance="subtle" isDisabled={busy} onClick={make}>
        {busy ? "Drafting..." : link ? "Draft again" : "Draft notice"}
      </Button>
    </Stack>
  );
}

function NotifyButton({ clock, timeZone, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const act = async (undo) => {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await invoke("markNotified", { packId: clock.packId, audience: clock.audience, undo }));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  if (clock.notified) {
    return (
      <Stack>
        <Text>{`Filed ${localStamp(clock.notified.at, timeZone)}`}</Text>
        {clock.margin && <Lozenge appearance={clock.margin.early ? "success" : "removed"}>{clock.margin.label}</Lozenge>}
        <User accountId={clock.notified.by} />
        <Button appearance="subtle" spacing="compact" isDisabled={busy} onClick={() => act(true)}>Undo</Button>
      </Stack>
    );
  }
  return (
    <Stack>
      <Button spacing="compact" isDisabled={busy} onClick={() => act(false)}>Mark filed</Button>
      {error && <Text>{error}</Text>}
    </Stack>
  );
}

/** The law's own words for this deadline, the official link and when it was last checked. */
function LawQuote({ clock }) {
  if (!clock.quote) return clock.source ? <Link href={clock.source} openNewTab>Read the source</Link> : null;
  const checked = clock.quoteChecked
    ? new Date(`${clock.quoteChecked}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : null;
  return (
    <Stack space="space.025">
      <Text>{`The law: "${clock.quote}"`}</Text>
      <Inline space="space.100">
        <Link href={clock.quoteUrl} openNewTab>{clock.quoteArticle}</Link>
        {checked && <Text>{`checked against the official text ${checked}`}</Text>}
      </Inline>
    </Stack>
  );
}

const ASSUMED = {
  determination: "Start assumed: awareness",
  "previous-stage": "From the previous deadline",
  affected: "Assumed: count not recorded",
};

/**
 * Reporting duties from the organisation profile: for each law, is this incident reportable
 * under it, and when was it classified or determined. Undecided stays fail safe.
 */
function RegimeDuties({ view, incident, aware, timeZone, onUpdated }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [dates, setDates] = useState({});
  const [affected, setAffected] = useState(view.affected === null ? "" : String(view.affected));
  const save = async (key, payload) => {
    setBusy(key);
    setError(null);
    try { onUpdated(await invoke("saveRegimeFacts", payload)); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };
  const when = (id) => dates[id] || { date: aware.date, time: aware.time };
  const setWhen = (id, part, value) => setDates((d) => ({ ...d, [id]: { ...when(id), [part]: value } }));
  return (
    <Stack space="space.100">
      <Heading size="small">Reporting duties (organisation profile)</Heading>
      <Text>These follow who your organisation is, not where the data lives. Undecided counts as reportable, so no deadline is missed.</Text>
      {view.regimes.map((r) => {
        const lz = r.reportable === false ? ["default", "Not reportable"] : r.reportable ? ["removed", "Reportable"]
          : r.addedLater ? ["default", "Added to the profile after this incident started: decide"] : ["moved", "Undecided: treated as reportable"];
        return (
          <Box key={r.id}>
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Strong>{r.name}</Strong>
                <Lozenge appearance={lz[0]}>{lz[1]}</Lozenge>
              </Inline>
              <Text>{`Is this a ${r.incidentTerm}? Report to: ${r.regulator}.`}</Text>
              {r.needsPersonalData && !incident.personalData && <Text>Only applies when personal data (health information) is involved.</Text>}
              <ButtonGroup>
                <Button spacing="compact" isDisabled={busy !== null} onClick={() => save(`${r.id}-yes`, { regimeId: r.id, reportable: true })}>Yes</Button>
                <Button spacing="compact" isDisabled={busy !== null} onClick={() => save(`${r.id}-no`, { regimeId: r.id, reportable: false })}>No</Button>
                {r.reportable !== null && <Button spacing="compact" appearance="subtle" isDisabled={busy !== null} onClick={() => save(`${r.id}-undo`, { regimeId: r.id, reportable: null })}>Undecided</Button>}
              </ButtonGroup>
              {r.determinationTerm && r.reportable !== false && (
                <Stack space="space.050">
                  <Text>{r.determinedAt ? `You ${r.determinationTerm} at ${r.determinedAt.replace("T", " ").slice(0, 16)} UTC.` : `When you ${r.determinationTerm} (${timeZone}). Until then the clock counts from awareness.`}</Text>
                  <Inline space="space.100" alignBlock="center">
                    <DatePicker value={when(r.id).date} onChange={(v) => setWhen(r.id, "date", v)} dateFormat="YYYY-MM-DD" />
                    <TimePicker value={when(r.id).time} onChange={(v) => setWhen(r.id, "time", v)} timeIsEditable />
                    <Button spacing="compact" isDisabled={busy !== null}
                      onClick={() => save(`${r.id}-when`, { regimeId: r.id, determinedDate: when(r.id).date, determinedTime: when(r.id).time })}>
                      {busy === `${r.id}-when` ? "Saving..." : "Record time"}
                    </Button>
                  </Inline>
                </Stack>
              )}
            </Stack>
          </Box>
        );
      })}
      {view.regimes.some((r) => r.usesAffected) && (
        <Inline space="space.100" alignBlock="center">
          <Text>People affected:</Text>
          <Textfield name="affected" type="number" value={affected} onChange={(e) => setAffected(e.target.value)} />
          <Button spacing="compact" isDisabled={busy !== null} onClick={() => save("affected", { affected: affected === "" ? null : affected })}>
            {busy === "affected" ? "Saving..." : "Record"}
          </Button>
        </Inline>
      )}
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
    </Stack>
  );
}

function ClockTable({ clocks, timeZone, onUpdated, drafts, stale, approvals }) {
  const rows = clocks.map((c, i) => {
    const lz = STATE_LOZENGE[c.state] || STATE_LOZENGE.running;
    return {
      key: `clock-${i}`,
      cells: [
        { key: "law", content: <Stack><Strong>{c.law}</Strong>{c.stageLabel && <Text>{c.stageLabel}</Text>}<Text>{c.article}</Text></Stack> },
        { key: "who", content: c.recipient ? c.recipient.charAt(0).toUpperCase() + c.recipient.slice(1) : (c.audience === "regulator" ? "Regulator" : "Individuals") },
        {
          key: "due",
          content: c.deadlineUtc ? (
            <Stack>
              <Strong>{c.deadlineLocal}</Strong>
              <Text>{`UTC ${c.deadlineUtc.replace("T", " ").replace("Z", "")}`}</Text>
              {c.hijriEn && <Text>{c.hijriEn}</Text>}
              {c.hijriAr && <Text>{c.hijriAr}</Text>}
              {c.condition && <Text>{`Applies if: ${c.condition}`}</Text>}
              {c.assumed && <Lozenge appearance="moved">{ASSUMED[c.assumed]}</Lozenge>}
              <LawQuote clock={c} />
            </Stack>
          ) : (
            <Stack>
              <Text>{c.rule}</Text>
              {c.condition && <Text>{`Applies if: ${c.condition}`}</Text>}
              <LawQuote clock={c} />
            </Stack>
          ),
        },
        {
          key: "state",
          content: (
            <Stack>
              <Lozenge appearance={lz.appearance}>{lz.text}</Lozenge>
              {c.remaining && <Text>{c.remaining}</Text>}
              {!c.verified && <Lozenge appearance="moved">Unverified</Lozenge>}
              <NotifyButton clock={c} timeZone={timeZone} onUpdated={onUpdated} />
              <DraftButton clock={c} drafts={drafts} stale={stale} />
              {(drafts || {})[`${c.packId}:${c.audience}`] && c.state !== "notified" && (
                <ApproveButton clock={c} approvals={approvals} onUpdated={onUpdated} />
              )}
            </Stack>
          ),
        },
      ],
    };
  });
  return (
    <DynamicTable
      head={{ cells: [
        { key: "law", content: "Law" }, { key: "who", content: "Notify" },
        { key: "due", content: "Deadline" }, { key: "state", content: "Status" },
      ] }}
      rows={rows}
    />
  );
}

const FACT_LOZENGE = {
  known: ["success", "Known"],
  answered: ["success", "Answered"],
  asked: ["inprogress", "Asked"],
  partial: ["moved", "Partly known"],
  missing: ["removed", "Missing"],
};

function FactSource({ fact }) {
  if (fact.answer) {
    return (
      <Stack>
        {fact.answer.sourceUrl ? <Link href={fact.answer.sourceUrl} openNewTab>{fact.answer.sourceKey}</Link>
          : <Text>{fact.answer.sourceKey || "Answered"}</Text>}
        {fact.answer.by && <User accountId={fact.answer.by} />}
      </Stack>
    );
  }
  if (fact.task) {
    return (
      <Stack>
        <Text>{`Task ${fact.task.issueKey}`}</Text>
        {fact.task.assignee && <User accountId={fact.task.assignee} />}
      </Stack>
    );
  }
  if (fact.status === "known") return <Text>From the incident and settings</Text>;
  if (fact.status === "partial") return <Text>{fact.value}</Text>;
  return <Text>Nobody asked yet</Text>;
}

function Readiness({ readiness, drill, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const ask = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke("createFactTasks");
      onUpdated(res);
      setMessage(res.tasksCreated?.length
        ? `Created ${res.tasksCreated.length} fact task(s): ${res.tasksCreated.map((t) => t.key).join(", ")}. Answers come back into the notice drafts when each task is done.`
        : "Every missing fact already has a task.");
    } catch (e) {
      setMessage(e.message);
    } finally { setBusy(false); }
  };
  const coreRows = readiness.core.map((c) => ({
    key: `core-${c.key}`,
    cells: [
      { key: "f", content: <Stack><Strong>{c.label}</Strong><Text>{c.value}</Text></Stack> },
      { key: "n", content: "Every clock" },
      { key: "s", content: <Lozenge appearance={c.confirmed ? "success" : "moved"}>{c.confirmed ? "Confirmed" : "Assumed"}</Lozenge> },
      { key: "w", content: c.confirmed ? <Stack>{c.by && <User accountId={c.by} />}<Text>{c.how}</Text></Stack>
        : <Text>Fail-safe until a person confirms</Text> },
    ],
  }));
  const itemRows = readiness.items.map((f) => {
    const [appearance, label] = FACT_LOZENGE[f.status];
    const laws = [...new Set(f.needs.map((n) => `${n.law} ${n.stageLabel || (n.audience === "regulator" ? "regulator" : "individuals")}`))];
    return {
      key: `item-${f.key}`,
      cells: [
        { key: "f", content: <Strong>{f.label}</Strong> },
        { key: "n", content: <Text>{laws.join(", ")}</Text> },
        { key: "s", content: <Lozenge appearance={appearance}>{label}</Lozenge> },
        { key: "w", content: <FactSource fact={f} /> },
      ],
    };
  });
  return (
    <Stack space="space.100">
      {drill && (
        <SectionMessage appearance="discovery" title={`Practice drill: ${drill.score} / 100`}>
          <Stack space="space.050">
            {drill.parts.map((p) => <Text key={p.label}>{`${p.label}: ${p.points} of ${p.max} (${p.detail})`}</Text>)}
            <Text>{`Running for ${drill.elapsed}.`}</Text>
          </Stack>
        </SectionMessage>
      )}
      <Heading size="small">Filing readiness</Heading>
      <ProgressBar value={readiness.percent / 100} ariaLabel={`Filing readiness ${readiness.percent}%`}
        appearance={readiness.ready ? "success" : "default"} />
      <Text>{`${readiness.percent}% ready: ${readiness.done} of ${readiness.total} required facts.${readiness.next ? ` Next: ${readiness.next}` : ""}`}</Text>
      <Text>Notices can be filed with the facts known so far and completed later (GDPR Art. 33(4), Saudi PDPL Implementing Regulation Art. 24(2)), so drafting is never blocked.</Text>
      <DynamicTable
        head={{ cells: [
          { key: "f", content: "Fact" }, { key: "n", content: "Needed for" },
          { key: "s", content: "Status" }, { key: "w", content: "Source or owner" },
        ] }}
        rows={[...coreRows, ...itemRows]}
      />
      {message && <SectionMessage appearance="information"><Text>{message}</Text></SectionMessage>}
      {readiness.missing.length > 0 && (
        <Box><Button isDisabled={busy} onClick={ask}>{busy ? "Creating tasks..." : `Ask for ${readiness.missing.length} missing fact(s)`}</Button></Box>
      )}
    </Stack>
  );
}

/**
 * Response team from the Teamwork Graph: the owner of each affected system (Data Map), the
 * owner's teams and their members, read as the viewer. One click calls them in with a comment
 * that mentions each person and names the soonest deadline.
 */
function ResponseTeam({ calledIn, onUpdated }) {
  const [team, setTeam] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  useEffect(() => {
    invoke("getResponseTeam").then(setTeam)
      .catch((e) => setTeam({ available: false, owners: [], reason: e.message }));
  }, []);
  const call = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke("callInTeam");
      onUpdated(res);
      setMessage(`Called in ${res.called.people} person(s)${res.called.teams.length ? ` from ${res.called.teams.join(", ")}` : ""}. They are mentioned in a comment on this work item.`);
    } catch (e) {
      setMessage(e.message);
    } finally { setBusy(false); }
  };
  if (!team) return <Spinner label="Reading the Teamwork Graph" />;
  const others = team.toCall || 0; // counted on the server: each person once, without the viewer
  return (
    <Stack space="space.100">
      <Heading size="small">Response team (Teamwork Graph)</Heading>
      {team.owners.length === 0 ? <Text>{team.reason}</Text> : (
        <>
          <Text>Technical fact tasks go to the owner of the affected system; legal and communication facts go to the privacy lead. Teams and members come from the Atlassian Teamwork Graph, limited to what you may see.</Text>
          <DynamicTable
            head={{ cells: [
              { key: "s", content: "Affected system" }, { key: "o", content: "Owner" },
              { key: "t", content: "Team" }, { key: "m", content: "Members" },
            ] }}
            rows={team.owners.flatMap((o) => (o.teams.length ? o.teams : [null]).map((t, i) => ({
              key: `${o.accountId}-${t ? t.id : "none"}`,
              cells: [
                { key: "s", content: i === 0 ? <Strong>{o.systems.join(", ")}</Strong> : "" },
                { key: "o", content: i === 0 ? <User accountId={o.accountId} /> : "" },
                { key: "t", content: t ? (t.url ? <Link href={t.url} openNewTab>{t.name}</Link> : <Text>{t.name}</Text>)
                  : <Text>{team.available ? "Not in a team yet" : "Not available"}</Text> },
                { key: "m", content: t ? (
                  <Inline space="space.100" shouldWrap>
                    {t.members.map((m) => <User key={m.accountId} accountId={m.accountId} />)}
                    {t.membersKnown === false && <Text>Other members could not be read.</Text>}
                  </Inline>
                ) : "" },
              ],
            })))}
          />
          {!team.available && team.reason && <Text>{team.reason}</Text>}
          {calledIn && <Text>{`Called in ${calledIn.people} person(s) on ${String(calledIn.at).slice(0, 16).replace("T", " ")} UTC.`}</Text>}
          {message && <SectionMessage appearance="information"><Text>{message}</Text></SectionMessage>}
          {team.available && others > 0 && (
            <Box><Button isDisabled={busy} onClick={call}>{busy ? "Posting..." : `Call in the team (${others} more ${others === 1 ? "person" : "people"})`}</Button></Box>
          )}
        </>
      )}
    </Stack>
  );
}

function History({ audit, timeZone, check }) {
  if (!audit || audit.length === 0) return null;
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Heading size="small">History</Heading>
        {check && (!check.ok ? <Lozenge appearance="removed">Tamper check FAILED</Lozenge>
          : check.complete ? <Lozenge appearance="success">Tamper check passed</Lozenge>
            : <Lozenge appearance="moved">Not fully checked</Lozenge>)}
      </Inline>
      {check && check.ok && !check.complete && check.unchained > 0 && <Text>{`${check.unchained} older entr${check.unchained === 1 ? "y has" : "ies have"} no hash, so only the ${check.chained} chained one(s) can be checked.`}</Text>}
      {check && check.ok && check.dropped > 0 && <Text>{`${check.dropped} older entr${check.dropped === 1 ? "y is" : "ies are"} no longer kept (the history holds the newest 100). The kept entries are chained to them, but the dropped ones cannot be shown.`}</Text>}
      {check && !check.ok && <Text>{`The history was changed outside the app: the chain breaks at entry ${check.brokenAt + 1}.`}</Text>}
      {check?.head && <Text>{`${check.chained} chained entr${check.chained === 1 ? "y" : "ies"}. Latest hash ${check.head.slice(0, 16)} (quoted in each filing comment).`}</Text>}
      {[...audit].reverse().slice(0, 10).map((e, i) => (
        <Inline key={i} space="space.100" alignBlock="center">
          <Text>{`${localStamp(e.at, timeZone)}: ${e.what}`}</Text>
          {e.by && <User accountId={e.by} />}
        </Inline>
      ))}
    </Stack>
  );
}

function Result({ incident, view, aware, settings, readiness, stale, drill, history, approvals, onReset, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const reset = async () => {
    setBusy(true);
    try { onReset(await invoke("resetIncident")); } finally { setBusy(false); }
  };
  if (editing) {
    return (
      <StartForm settings={settings} initial={{ ...incident, aware }}
        onStarted={(next) => { setEditing(false); onUpdated(next); }}
        onCancel={() => setEditing(false)} />
    );
  }
  return (
    <Stack space="space.200">
      {incident.auto && !incident.confirmed && (
        <SectionMessage appearance="warning" title="Started automatically: please confirm">
          <Text>{`The clocks started when this issue got the label "${settings.incidentLabel}". They count from when the issue was created and assume personal data is involved, so no deadline is missed. Confirm the affected systems and the time you became aware.`}</Text>
          <Button appearance="primary" onClick={() => setEditing(true)}>Confirm details</Button>
        </SectionMessage>
      )}
      {!incident.personalData && (
        <SectionMessage appearance="information" title="No personal data recorded">
          <Text>{view.regimes.length ? "No privacy-law clocks run without personal data. Reporting duties from your organisation profile still apply." : "No breach clocks run unless personal data is involved."}</Text>
        </SectionMessage>
      )}
      {view.clocks.length > 0 && (
        <ClockTable clocks={view.clocks} timeZone={settings.timeZone} onUpdated={onUpdated}
          drafts={incident.drafts} stale={stale} approvals={approvals} />
      )}
      {view.regimes.length > 0 && (
        <RegimeDuties view={view} incident={incident} aware={aware} timeZone={settings.timeZone} onUpdated={onUpdated} />
      )}
      {readiness && incident.personalData && (
        <Readiness readiness={readiness} drill={drill} onUpdated={onUpdated} />
      )}
      {(incident.systemIds || []).length > 0 && (
        <ResponseTeam calledIn={incident.calledIn} onUpdated={onUpdated} />
      )}
      <Heading size="small">Laws in scope</Heading>
      {view.laws.length === 0 && <Text>No law in the packs applies with these settings.</Text>}
      {view.laws.map((l) => (
        <Box key={l.id}>
          <Inline space="space.100" alignBlock="center">
            <Strong>{l.name}</Strong>
            {l.regulatorUrl ? <Link href={l.regulatorUrl} openNewTab>{l.regulator}</Link>
              : <Text>{l.regulator}</Text>}
          </Inline>
          {l.why.map((w, i) => (
            <Text key={i}>{w.effect ? `${w.cause}. ${w.effect}: ${w.cite}.` : w.cause}</Text>
          ))}
          {l.caveats.map((c, i) => <Text key={`c${i}`}>{`Note: ${c}`}</Text>)}
        </Box>
      ))}
      <Heading size="small">Not in scope</Heading>
      <Text>{view.notInScope.map((l) => l.name).join(", ")}</Text>
      {view.assumptions.map((a, i) => (
        <SectionMessage key={i} appearance="warning"><Text>{a}</Text></SectionMessage>
      ))}
      <Text>{`Awareness: ${incident.awareAt.replace("T", " ").slice(0, 16)} UTC`}</Text>
      {view.systemsRecorded?.changed && (
        <Text>{`Affected systems as recorded when the facts were confirmed: ${view.systems.map((s) => `${s.name} (${s.region})`).join(", ")}. The Data Map has changed since; this incident keeps what was confirmed. Use Edit details to confirm again against today's Data Map.`}</Text>
      )}
      <History audit={incident.audit} timeZone={settings.timeZone} check={history} />
      <Text>{view.disclaimer}</Text>
      <ButtonGroup>
        {(!incident.auto || incident.confirmed) && (
          <Button appearance="subtle" onClick={() => setEditing(true)}>Edit details</Button>
        )}
        <Button appearance="subtle" onClick={reset} isDisabled={busy}>Reset clocks</Button>
      </ButtonGroup>
    </Stack>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    invoke("getIncident").then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Spinner label="Loading Breach Clock" />;
  const update = (next) => setData({ ...data, ...next });
  return data.incident
    ? <Result incident={data.incident} view={data.view} aware={data.aware} readiness={data.readiness}
      stale={data.stale} drill={data.drill} history={data.history} approvals={data.approvals} settings={data.settings} onReset={update} onUpdated={update} />
    : <StartForm settings={data.settings} onStarted={update} />;
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
