/**
 * Admin settings page (UI Kit): where the organisation does business (markets), where the
 * controller is established, the time zone for deadlines, and the Data Map of systems
 * (name, cloud region, data categories). "Load demo scenario" fills in a fictional
 * Riyadh fintech so judges can try the app in one click.
 */
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box, Button, ButtonGroup, Checkbox, DynamicTable, Heading, Inline, Label, SectionMessage,
  Select, Spinner, Stack, Strong, Text, Textfield,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const EMPTY_SYSTEM = { name: "", region: "", categories: "" };

function App() {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(EMPTY_SYSTEM);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState(null);
  const [demoProject, setDemoProject] = useState(null);

  useEffect(() => {
    invoke("getSettings").then((d) => { setData(d); setSettings(d.settings); })
      .catch((e) => setMessage({ appearance: "error", text: e.message }));
  }, []);

  if (!settings) {
    return message ? <SectionMessage appearance="error"><Text>{message.text}</Text></SectionMessage>
      : <Spinner label="Loading settings" />;
  }

  const run = async (name, payload, okText) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke(name, payload);
      setSettings(res.settings);
      setMessage({ appearance: "success", text: okText });
    } catch (e) {
      setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const toggleMarket = (code) => setSettings({
    ...settings,
    markets: settings.markets.includes(code)
      ? settings.markets.filter((m) => m !== code) : [...settings.markets, code],
  });

  const addSystem = () => {
    if (!draft.name.trim() || !draft.region.trim()) {
      setMessage({ appearance: "warning", text: "A system needs a name and a cloud region" });
      return;
    }
    setSettings({ ...settings, systems: [...settings.systems, {
      name: draft.name.trim(), region: draft.region.trim(),
      categories: draft.categories.split(",").map((c) => c.trim()).filter(Boolean),
    }] });
    setDraft(EMPTY_SYSTEM);
  };

  const removeSystem = (index) => setSettings({
    ...settings, systems: settings.systems.filter((_, i) => i !== index),
  });

  const controllerOptions = data.countries.map((c) => ({ label: c.name, value: c.code }));

  const loadProjects = async () => {
    try { setProjects(await invoke("listProjects")); } catch (e) { setMessage({ appearance: "error", text: e.message }); }
  };

  const createDemo = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke("createDemoIncidents", { projectKey: demoProject?.value });
      setSettings(res.settings);
      setMessage({ appearance: "success", text: `Created ${res.created.join(", ")}. Open any of them: the Breach Clock sidebar shows its clocks. Every clock state is covered: due in 24 hours, due in 6 hours, overdue, waiting for confirmation, and no personal data.` });
    } catch (e) {
      setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.300">
      <Heading size="large">Amanah Breach Clock settings</Heading>
      <Text>Breach Clock works out which privacy laws apply to an incident and when each
        notification is due. Legal outcomes come from versioned law packs with sources, not
        from AI. It is an engineering aid, not legal advice.</Text>

      {message && (
        <SectionMessage appearance={message.appearance}><Text>{message.text}</Text></SectionMessage>
      )}

      <Box>
        <ButtonGroup>
          <Button appearance="primary" isDisabled={busy}
            onClick={() => run("saveSettings", { settings }, "Settings saved")}>Save settings</Button>
          <Button isDisabled={busy}
            onClick={() => run("loadDemoScenario", {}, "Demo scenario loaded and saved")}>
            Load demo scenario</Button>
        </ButtonGroup>
      </Box>

      <SectionMessage appearance="discovery" title="Judge mode: try it in one minute">
        <Stack space="space.100">
          <Text>Creates five fictional incidents in a project you choose, with clocks already running in every state, and loads the demo company (a Riyadh fintech with customers in Saudi Arabia, the UAE and Germany).</Text>
          {projects === null ? (
            <Box><Button onClick={loadProjects}>Choose a project</Button></Box>
          ) : (
            <Inline space="space.100" alignBlock="end">
              <Select inputId="demoProject" placeholder="Project"
                options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
                value={demoProject} onChange={setDemoProject} />
              <Button appearance="primary" isDisabled={busy || !demoProject} onClick={createDemo}>
                Create demo incidents</Button>
            </Inline>
          )}
        </Stack>
      </SectionMessage>

      <Stack space="space.100">
        <Heading size="small">Markets (where your data subjects are)</Heading>
        <Inline space="space.200" shouldWrap>
          {data.countries.map((c) => (
            <Checkbox key={c.code} value={c.code} label={c.name}
              isChecked={settings.markets.includes(c.code)} onChange={() => toggleMarket(c.code)} />
          ))}
        </Inline>
      </Stack>

      <Inline space="space.300" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="controller">Controller established in</Label>
          <Select inputId="controller" options={controllerOptions} isClearable
            value={controllerOptions.find((o) => o.value === settings.controllerCountry) || null}
            onChange={(o) => setSettings({ ...settings, controllerCountry: o ? o.value : null })} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="tz">Time zone for deadlines (IANA)</Label>
          <Textfield id="tz" value={settings.timeZone}
            onChange={(e) => setSettings({ ...settings, timeZone: e.target.value })} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="dpo">Contact point for notices (name, role, email)</Label>
          <Textfield id="dpo" value={settings.dpoContact || ""}
            onChange={(e) => setSettings({ ...settings, dpoContact: e.target.value })} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="space">Confluence space key for notice drafts</Label>
          <Textfield id="space" value={settings.noticeSpaceKey || ""}
            onChange={(e) => setSettings({ ...settings, noticeSpaceKey: e.target.value })} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="label">Incident label (starts clocks automatically)</Label>
          <Textfield id="label" value={settings.incidentLabel}
            onChange={(e) => setSettings({ ...settings, incidentLabel: e.target.value })} />
        </Stack>
      </Inline>

      <Stack space="space.100">
        <Heading size="small">Data Map: systems that hold personal data</Heading>
        <DynamicTable
          head={{ cells: [
            { key: "n", content: "System" }, { key: "r", content: "Cloud region" },
            { key: "c", content: "Data categories" }, { key: "a", content: "" },
          ] }}
          rows={settings.systems.map((s, i) => ({
            key: `s${i}`,
            cells: [
              { key: "n", content: s.name },
              { key: "r", content: s.region },
              { key: "c", content: (s.categories || []).join(", ") },
              { key: "a", content: <Button appearance="subtle" onClick={() => removeSystem(i)}>
                Remove</Button> },
            ],
          }))}
          emptyView="No systems yet. Add one below or load the demo scenario."
        />
        <Strong>Add a system</Strong>
        <Inline space="space.100" shouldWrap alignBlock="end">
          <Textfield placeholder="Name, e.g. CRM" value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          <Textfield placeholder="Region, e.g. eu-central-1" value={draft.region}
            onChange={(e) => setDraft({ ...draft, region: e.target.value })} />
          <Textfield placeholder="Categories, comma separated" value={draft.categories}
            onChange={(e) => setDraft({ ...draft, categories: e.target.value })} />
          <Button onClick={addSystem}>Add</Button>
        </Inline>
        <Text>Remember to save after adding or removing systems.</Text>
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
