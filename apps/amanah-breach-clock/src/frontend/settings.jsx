/**
 * Admin settings page (UI Kit): where the organisation does business (markets), where the
 * controller is established, the time zone for deadlines, and the Data Map of systems
 * (name, cloud region, data categories). "Load demo scenario" fills in a fictional
 * Riyadh fintech so judges can try the app in one click.
 */
import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box, Button, ButtonGroup, Checkbox, DynamicTable, Heading, Inline, Label, Link, SectionMessage,
  Select, Spinner, Stack, Strong, Text, Textfield, User, UserPicker, xcss,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const EMPTY_SYSTEM = { name: "", region: "", categories: "" };
// Plain names for the settings a save changed (the log keeps names only, never values).
const FIELD_NAMES = {
  markets: "markets", controllerCountry: "controller country", regimes: "reporting duties", timeZone: "time zone",
  incidentLabel: "incident label", dpoContact: "contact point", noticeSpaceKey: "Confluence space",
  factOwner: "privacy lead", requireApproval: "four-eyes rule", systems: "Data Map", systemOwners: "system owners",
};
const VIA_NAMES = { demo: "demo scenario", "judge-mode": "judge mode", drill: "practice drill" };
/** What a settings save did to the incidents whose laws changed with it. */
const scopeNote = (scope) => (scope?.changed
  ? `. ${scope.changed} incident(s) changed their laws in scope: ${scope.recorded} got a history entry now${
    scope.later ? `, ${scope.later} get theirs within the hour` : ""}; those with a notice still open also got a comment.`
  : "");
// Wide enough for "Project name (KEY)" on one line.
const PROJECT_PICKER = xcss({ width: "280px" });

function App() {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(EMPTY_SYSTEM);
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [projects, setProjects] = useState(null);
  const [demoProject, setDemoProject] = useState(null);
  const [register, setRegister] = useState(null);
  const [log, setLog] = useState([]);
  const [confirmReplace, setConfirmReplace] = useState(null);
  // Text fields are uncontrolled (defaultValue): a controlled UI Kit field round-trips every
  // keystroke through the bridge and drops characters when typing fast. formKey remounts the
  // fields whenever settings are replaced from the server; draftKey clears the add-system row.
  const [formKey, setFormKey] = useState(0);
  const [draftKey, setDraftKey] = useState(0);
  const loaded = (next) => { setSettings(next); setFormKey((k) => k + 1); };

  useEffect(() => {
    invoke("getSettings").then((d) => { setData(d); loaded(d.settings); setLog(d.log || []); })
      .catch((e) => setMessage({ appearance: "error", text: e.message }));
  }, []);

  if (!settings) {
    return message ? <SectionMessage appearance="error"><Text>{message.text}</Text></SectionMessage>
      : <Spinner label="Loading settings" />;
  }

  // The demo never replaces a site's own settings without an explicit yes (the server refuses
  // with REPLACE_SETTINGS and this page then asks).
  const needsYes = (e, action) => {
    if (!String(e.message || "").includes("REPLACE_SETTINGS")) return false;
    setConfirmReplace(action);
    return true;
  };

  const run = async (name, payload, okText) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke(name, payload);
      loaded(res.settings);
      if (res.log) setLog(res.log);
      setConfirmReplace(null);
      setMessage({ appearance: "success", text: `${okText}${scopeNote(res.scope)}` });
    } catch (e) {
      if (!needsYes(e, "load")) setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const toggleMarket = (code) => setSettings((cur) => ({
    ...cur,
    markets: cur.markets.includes(code)
      ? cur.markets.filter((m) => m !== code) : [...cur.markets, code],
  }));

  const toggleRegime = (id) => setSettings((cur) => {
    const list = cur.regimes || [];
    return { ...cur, regimes: list.includes(id) ? list.filter((r) => r !== id) : [...list, id] };
  });

  const addSystem = () => {
    if (!draft.name.trim() || !draft.region.trim()) {
      setMessage({ appearance: "warning", text: "A system needs a name and a cloud region" });
      return;
    }
    setSettings((cur) => ({ ...cur, systems: [...cur.systems, {
      name: draft.name.trim(), region: draft.region.trim(),
      categories: draft.categories.split(",").map((c) => c.trim()).filter(Boolean),
    }] }));
    setDraft(EMPTY_SYSTEM);
    setDraftKey((k) => k + 1);
  };

  const removeSystem = (index) => setSettings((cur) => ({
    ...cur, systems: cur.systems.filter((_, i) => i !== index),
  }));

  const controllerOptions = data.countries.map((c) => ({ label: c.name, value: c.code }));

  const loadProjects = async () => {
    try { setProjects(await invoke("listProjects")); } catch (e) { setMessage({ appearance: "error", text: e.message }); }
  };

  const createDemo = async (replace = false) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke("createDemoIncidents", { projectKey: demoProject?.value, replace });
      loaded(res.settings);
      if (res.log) setLog(res.log);
      setConfirmReplace(null);
      setMessage({ appearance: "success", text: `Created ${res.created.join(", ")}. Open any of them: the Breach Clock sidebar shows its clocks. Every clock state is covered: due in 24 hours, due in 6 hours, overdue, waiting for confirmation, no personal data, and a DORA outage with its initial notification filed and the next report running.` });
    } catch (e) {
      if (!needsYes(e, "demo")) setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const createRegister = async () => {
    setBusy(true);
    setMessage(null);
    setRegister(null);
    try {
      setRegister(await invoke("createRegister"));
    } catch (e) {
      setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const startDrill = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await invoke("startDrill", { projectKey: demoProject?.value });
      loaded(res.settings);
      if (res.log) setLog(res.log);
      setMessage({ appearance: "success", text: `Practice drill ${res.created} started: its clock is running now. Run the response as if it were real; the Breach Clock panel on ${res.created} scores it out of 100.` });
    } catch (e) {
      setMessage({ appearance: "error", text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.300">
      <Heading size="large">Amanah Breach Clock settings</Heading>
      <Text>Breach Clock works out which privacy laws and reporting duties apply to an incident and when each
        notification is due. Legal outcomes come from versioned law packs with sources, not
        from AI. It is an engineering aid, not legal advice.</Text>

      {message && (
        <SectionMessage appearance={message.appearance}><Text>{message.text}</Text></SectionMessage>
      )}

      {confirmReplace && (
        <SectionMessage appearance="warning" title="This site already has its own settings">
          <Stack space="space.100">
            <Text>The demo replaces your markets, controller country and Data Map with a fictional company. Your current settings are backed up first. Open incidents are then assessed against the demo company.</Text>
            <ButtonGroup>
              <Button appearance="warning" isDisabled={busy}
                onClick={() => (confirmReplace === "demo" ? createDemo(true)
                  : run("loadDemoScenario", { replace: true }, "Demo scenario loaded and saved"))}>
                Replace my settings with the demo</Button>
              <Button isDisabled={busy} onClick={() => setConfirmReplace(null)}>Keep my settings</Button>
            </ButtonGroup>
          </Stack>
        </SectionMessage>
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
          <Text>Creates six fictional incidents in a project you choose, with clocks already running in every state, and loads the demo company (a Riyadh fintech with customers in Saudi Arabia, the UAE and Germany, and an EU e-money licence, so DORA applies). Or start a practice drill: one fictional incident whose clock starts now, scored out of 100.</Text>
          {projects === null ? (
            <Box><Button onClick={loadProjects}>Choose a project</Button></Box>
          ) : (
            <Inline space="space.100" alignBlock="end">
              <Box xcss={PROJECT_PICKER}>
                <Select inputId="demoProject" placeholder="Choose a project"
                  options={projects.map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }))}
                  value={demoProject} onChange={setDemoProject} />
              </Box>
              <Button appearance="primary" isDisabled={busy || !demoProject} onClick={() => createDemo(false)}>
                Create demo incidents</Button>
              <Button isDisabled={busy || !demoProject} onClick={startDrill}>
                Start a practice drill</Button>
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

      <Stack space="space.100">
        <Heading size="small">Reporting duties (who your organisation is)</Heading>
        <Text>Tick the incident-reporting laws that cover your organisation. They run on every incident, with or without personal data, until a person records that the incident is not reportable under that law.</Text>
        {(data.regimes || []).map((r) => (
          <Checkbox key={r.id} value={r.id} label={`${r.name}: ${r.label}`}
            isChecked={(settings.regimes || []).includes(r.id)} onChange={() => toggleRegime(r.id)} />
        ))}
      </Stack>

      <Stack space="space.050">
        <Heading size="small">Four-eyes rule</Heading>
        <Checkbox value="requireApproval" label="Require a second person to approve a notice draft before it can be marked filed"
          isChecked={Boolean(settings.requireApproval)} onChange={() => setSettings((cur) => ({ ...cur, requireApproval: !cur.requireApproval }))} />
      </Stack>

      <Inline space="space.300" shouldWrap>
        <Stack space="space.050">
          <Label labelFor="controller">Controller established in</Label>
          <Select inputId="controller" options={controllerOptions} isClearable
            value={controllerOptions.find((o) => o.value === settings.controllerCountry) || null}
            onChange={(o) => setSettings((cur) => ({ ...cur, controllerCountry: o ? o.value : null }))} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="tz">Time zone for deadlines (IANA)</Label>
          <Textfield id="tz" key={`tz-${formKey}`} defaultValue={settings.timeZone}
            onChange={(e) => { const v = e.target.value; setSettings((cur) => ({ ...cur, timeZone: v })); }} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="dpo">Contact point for notices (name, role, email)</Label>
          <Textfield id="dpo" key={`dpo-${formKey}`} defaultValue={settings.dpoContact || ""}
            onChange={(e) => { const v = e.target.value; setSettings((cur) => ({ ...cur, dpoContact: v })); }} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="space">Confluence space key for notice drafts</Label>
          <Textfield id="space" key={`space-${formKey}`} defaultValue={settings.noticeSpaceKey || ""}
            onChange={(e) => { const v = e.target.value; setSettings((cur) => ({ ...cur, noticeSpaceKey: v })); }} />
        </Stack>
        <Stack space="space.050">
          <UserPicker label="Fact tasks go to (privacy lead)" name="factOwner" key={`owner-${formKey}`}
            defaultValue={settings.factOwner || undefined}
            onChange={(u) => setSettings((cur) => ({ ...cur, factOwner: u?.id || null }))} />
        </Stack>
        <Stack space="space.050">
          <Label labelFor="label">Incident label (starts clocks automatically)</Label>
          <Textfield id="label" key={`label-${formKey}`} defaultValue={settings.incidentLabel}
            onChange={(e) => { const v = e.target.value; setSettings((cur) => ({ ...cur, incidentLabel: v })); }} />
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
          <Textfield placeholder="Name, e.g. CRM" key={`d-name-${draftKey}`} defaultValue=""
            onChange={(e) => { const v = e.target.value; setDraft((cur) => ({ ...cur, name: v })); }} />
          <Textfield placeholder="Region, e.g. eu-central-1" key={`d-region-${draftKey}`} defaultValue=""
            onChange={(e) => { const v = e.target.value; setDraft((cur) => ({ ...cur, region: v })); }} />
          <Textfield placeholder="Categories, comma separated" key={`d-categories-${draftKey}`} defaultValue=""
            onChange={(e) => { const v = e.target.value; setDraft((cur) => ({ ...cur, categories: v })); }} />
          <Button onClick={addSystem}>Add</Button>
        </Inline>
        <Text>Remember to save after adding or removing systems.</Text>
      </Stack>

      {settings.systems.length > 0 && (
        <Stack space="space.100">
          <Heading size="small">System owners (Teamwork Graph)</Heading>
          <Text>Name the person who owns each system. When an incident affects it, Breach Clock reads the owner's teams and teammates from the Atlassian Teamwork Graph, sends the technical fact tasks to the owner and can call the whole team in. Optional: without an owner, fact tasks go to the privacy lead.</Text>
          <Inline space="space.200" shouldWrap alignBlock="end">
            {settings.systems.map((s, i) => (
              <Box key={`sys-owner-${s.id || s.name}-${formKey}`} xcss={PROJECT_PICKER}>
                <UserPicker label={`Owner of ${s.name}`} name={`owner-${i}`}
                  defaultValue={s.owner || undefined}
                  onChange={(u) => setSettings((cur) => ({ ...cur,
                    systems: cur.systems.map((x, j) => (j === i ? { ...x, owner: u?.id || null } : x)) }))} />
              </Box>
            ))}
          </Inline>
          <Text>Remember to save after changing an owner.</Text>
        </Stack>
      )}

      <Stack space="space.100">
        <Heading size="small">Breach register</Heading>
        <Text>GDPR Art. 33(5) asks you to document every personal data breach, notified or not, with its facts, effects and the action taken. One click builds that register as an unpublished Confluence draft from the incidents you can see in Jira: what was owed to whom, what was filed and how early, and the tamper check of each history.</Text>
        <Box><Button isDisabled={busy} onClick={createRegister}>Create breach register in Confluence</Button></Box>
        {register && (
          <SectionMessage appearance="success">
            <Text>{`Register draft created with ${register.count} incident(s)${register.drills ? `, ${register.drills} practice drill(s) left out` : ""}${register.hidden ? `, ${register.hidden} you cannot see left out` : ""}. `}
              <Link href={register.url} openNewTab>Open the draft in Confluence</Link></Text>
          </SectionMessage>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Settings changes</Heading>
        <Text>Every save is logged: when, who and which settings changed (not their values). When a save changes the laws an incident is under, that incident gets a history entry, and a comment if a notice is still open. An incident whose facts a person confirmed keeps its affected systems as they were confirmed.</Text>
        {log.length === 0 ? <Text>No changes logged yet.</Text> : (
          <DynamicTable
            head={{ cells: [{ key: "t", content: "When (UTC)" }, { key: "w", content: "Who" }, { key: "f", content: "What changed" }] }}
            rows={log.map((e, i) => ({
              key: `log${i}`,
              cells: [
                { key: "t", content: String(e.at || "").slice(0, 16).replace("T", " ") },
                { key: "w", content: e.by ? <User accountId={e.by} /> : "account closed or unknown" },
                { key: "f", content: `${(e.fields || []).map((f) => FIELD_NAMES[f] || f).join(", ")}${VIA_NAMES[e.via] ? ` (${VIA_NAMES[e.via]})` : ""}` },
              ],
            }))}
          />
        )}
      </Stack>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
