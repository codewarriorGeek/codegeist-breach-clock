/**
 * The form that starts a breach clock or confirms one started automatically. Shared by the
 * issue panel and the issue sidebar.
 */
import React, { useState } from "react";
import {
  Button, ButtonGroup, Checkbox, DatePicker, Inline, Label, SectionMessage, Stack, Strong, Text,
  TimePicker, Toggle,
} from "@forge/react";
import { invoke } from "@forge/bridge";

/** Today's date and time as wall clock in the given zone ("YYYY-MM-DD", "HH:mm"). */
function nowIn(timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function StartForm({ settings, onStarted, initial, onCancel }) {
  const start = initial?.aware || nowIn(settings.timeZone);
  const [personalData, setPersonalData] = useState(initial ? initial.personalData : true);
  const [systemIds, setSystemIds] = useState(initial ? initial.systemIds : []);
  const [awareDate, setAwareDate] = useState(start.date);
  const [awareTime, setAwareTime] = useState(start.time);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const toggleSystem = (id) => setSystemIds((ids) => (ids.includes(id)
    ? ids.filter((x) => x !== id) : [...ids, id]));
  // Systems recorded at an earlier confirmation that are no longer in the Data Map: still shown,
  // so they stay ticked unless a person unticks them.
  const live = new Set(settings.systems.map((s) => s.id));
  const recorded = (initial?.systemsSnapshot || []).filter((s) => !live.has(s.id));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      onStarted(await invoke("saveIncident", { personalData, systemIds, awareDate, awareTime }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (settings.systems.length === 0 && settings.markets.length === 0 && (settings.regimes || []).length === 0) {
    return (
      <SectionMessage appearance="information" title="Set up Breach Clock first">
        <Text>A Jira admin needs to add your markets and systems in Apps, Amanah Breach Clock.
          There is a one-click demo scenario there.</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <Toggle id="pd" isChecked={personalData} onChange={() => setPersonalData(!personalData)} />
        <Label labelFor="pd">Personal data involved?</Label>
      </Inline>
      <Stack space="space.050">
        <Strong>Affected systems</Strong>
        {settings.systems.map((s) => (
          <Checkbox key={s.id} value={s.id} isChecked={systemIds.includes(s.id)}
            onChange={() => toggleSystem(s.id)} label={`${s.name} (${s.region})`} />
        ))}
        {recorded.map((s) => (
          <Checkbox key={`rec-${s.id}`} value={s.id} isChecked={systemIds.includes(s.id)}
            onChange={() => toggleSystem(s.id)} label={`${s.name} (${s.region}), no longer in the Data Map`} />
        ))}
      </Stack>
      <Stack space="space.050">
        <Strong>{`When did you become aware? (${settings.timeZone})`}</Strong>
        <Inline space="space.100">
          <DatePicker value={awareDate} onChange={setAwareDate} dateFormat="YYYY-MM-DD" />
          <TimePicker value={awareTime} onChange={setAwareTime} timeIsEditable />
        </Inline>
      </Stack>
      {error && <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>}
      <ButtonGroup>
        <Button appearance="primary" onClick={submit} isDisabled={busy}>
          {busy ? "Saving..." : initial ? "Confirm and update clocks" : "Start clocks"}
        </Button>
        {onCancel && <Button appearance="subtle" onClick={onCancel}>Cancel</Button>}
      </ButtonGroup>
    </Stack>
  );
}

