/**
 * Breach Clock issue panel (UI Kit). Two states:
 *  1. Not started: ask "Personal data involved?", which systems are affected and when the
 *     organisation became aware, then start the clocks.
 *  2. Started: the laws in scope (with reasons), each notification clock with its
 *     deadline in local time, UTC and Hijri, and the laws not in scope.
 */
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box, Button, ButtonGroup, DynamicTable, Heading, Inline, Link, Lozenge, SectionMessage, Spinner,
  Stack, Strong, Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { StartForm } from "./start-form.jsx";

const STATE_LOZENGE = {
  overdue: { appearance: "removed", text: "Overdue" },
  "due-6h": { appearance: "removed", text: "Due in 6h" },
  "due-24h": { appearance: "moved", text: "Due in 24h" },
  running: { appearance: "inprogress", text: "Running" },
  "no-fixed-deadline": { appearance: "default", text: "No fixed hours" },
};

function ClockTable({ clocks }) {
  const rows = clocks.map((c, i) => {
    const lz = STATE_LOZENGE[c.state] || STATE_LOZENGE.running;
    return {
      key: `clock-${i}`,
      cells: [
        { key: "law", content: <Stack><Strong>{c.law}</Strong><Text>{c.article}</Text></Stack> },
        { key: "who", content: c.audience === "regulator" ? "Regulator" : "Individuals" },
        {
          key: "due",
          content: c.deadlineUtc ? (
            <Stack>
              <Strong>{c.deadlineLocal}</Strong>
              <Text>{`UTC ${c.deadlineUtc.replace("T", " ").replace("Z", "")}`}</Text>
              {c.hijriEn && <Text>{c.hijriEn}</Text>}
              {c.hijriAr && <Text>{c.hijriAr}</Text>}
              {c.condition && <Text>{`Applies if: ${c.condition}`}</Text>}
              {c.source && <Link href={c.source} openNewTab>Read the source</Link>}
            </Stack>
          ) : (
            <Stack>
              <Text>{c.rule}</Text>
              {c.condition && <Text>{`Applies if: ${c.condition}`}</Text>}
              {c.source && <Link href={c.source} openNewTab>Read the source</Link>}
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

function Result({ incident, view, aware, settings, onReset, onUpdated }) {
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
          <Text>No breach clocks run unless personal data is involved.</Text>
        </SectionMessage>
      )}
      {view.clocks.length > 0 && <ClockTable clocks={view.clocks} />}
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
    ? <Result incident={data.incident} view={data.view} aware={data.aware}
      settings={data.settings} onReset={update} onUpdated={update} />
    : <StartForm settings={data.settings} onStarted={update} />;
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
