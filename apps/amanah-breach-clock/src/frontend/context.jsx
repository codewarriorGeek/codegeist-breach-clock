/**
 * Breach Clock in the issue sidebar (jira:issueContext). Unlike the issue panel it shows on
 * every issue without being added, so a clock started by the incident label is seen at once.
 * Compact: the next fixed deadline, the countdown, and a prompt to confirm auto-started clocks.
 * The full detail stays in the Breach Clock issue panel.
 */
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Button, Lozenge, SectionMessage, Spinner, Stack, Strong, Text,
} from "@forge/react";
import { invoke } from "@forge/bridge";
import { StartForm } from "./start-form.jsx";

const LOZENGE = {
  overdue: ["removed", "Overdue"],
  "due-6h": ["removed", "Due in 6h"],
  "due-24h": ["moved", "Due in 24h"],
  running: ["inprogress", "Running"],
};

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    invoke("getIncident").then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <Text>{error}</Text>;
  if (!data) return <Spinner label="Loading Breach Clock" />;
  if (!data.incident) {
    return (
      <Text>{`No breach clock on this issue. Add the label "${data.settings.incidentLabel}" or open the Breach Clock panel to start one.`}</Text>
    );
  }
  if (editing) {
    return (
      <StartForm settings={data.settings} initial={{ ...data.incident, aware: data.aware }}
        onStarted={(next) => { setEditing(false); setData({ ...data, ...next }); }}
        onCancel={() => setEditing(false)} />
    );
  }
  const fixed = data.view.clocks.filter((c) => c.deadlineUtc && c.state !== "notified");
  const sent = data.view.clocks.filter((c) => c.state === "notified");
  const next = fixed.find((c) => c.state === "overdue") || fixed[0];
  const markNext = async () => {
    setBusy(true);
    try {
      for (const c of fixed.filter((k) => k.deadlineUtc === next.deadlineUtc)) {
        setData({ ...data, ...(await invoke("markNotified", { packId: c.packId, audience: c.audience })) });
      }
    } finally { setBusy(false); }
  };
  const laws = fixed.filter((c) => c.deadlineUtc === next?.deadlineUtc).map((c) => c.law);
  const [appearance, label] = LOZENGE[next?.state] || LOZENGE.running;
  return (
    <Stack space="space.100">
      {data.incident.auto && !data.incident.confirmed && (
        <SectionMessage appearance="warning">
          <Stack space="space.100">
            <Text>Started automatically, assuming personal data and counting from issue creation. Please confirm.</Text>
            <Button appearance="primary" onClick={() => setEditing(true)}>Confirm details</Button>
          </Stack>
        </SectionMessage>
      )}
      {next ? (
        <Stack space="space.050">
          <Lozenge appearance={appearance}>{label}</Lozenge>
          <Strong>{next.remaining}</Strong>
          <Text>{`Next: ${next.stageLabel ? `${next.stageLabel} to the ${next.recipient}` : next.audience === "regulator" ? "notify the regulator" : "notify the individuals"} by ${next.deadlineLocal}`}</Text>
          <Text>{laws.join(", ")}</Text>
          <Button spacing="compact" isDisabled={busy} onClick={markNext}>
            {laws.length > 1 ? "Mark these filed" : "Mark filed"}
          </Button>
        </Stack>
      ) : sent.length ? (
        <Stack space="space.050">
          <Lozenge appearance="success">Filed</Lozenge>
          <Text>All fixed-deadline notices are recorded as filed. Open-ended duties are in the panel.</Text>
        </Stack>
      ) : (
        <Text>No law in scope sets a fixed number of hours. Duties still apply without undue delay.</Text>
      )}
      {sent.length > 0 && <Text>{`Filed: ${sent.map((k) => `${k.law}${k.margin ? ` (${k.margin.label})` : ""}`).join(", ")}`}</Text>}
      {data.readiness && data.incident.personalData && (
        <Text>{`Filing readiness: ${data.readiness.percent}% (${data.readiness.done} of ${data.readiness.total} facts)`}</Text>
      )}
      {data.drill && <Text>{`Practice drill score: ${data.drill.score} / 100`}</Text>}
      <Text>{`Systems: ${data.view.systems.map((s) => s.name).join(", ") || "none ticked yet"}`}</Text>
      {fixed.length > laws.length && (
        <Text>{`${fixed.length - laws.length} more fixed deadline(s) in the panel.`}</Text>
      )}
      {(!data.incident.auto || data.incident.confirmed) && (
        <Button appearance="subtle" onClick={() => setEditing(true)}>Edit details</Button>
      )}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
