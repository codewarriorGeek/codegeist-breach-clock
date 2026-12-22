# Amanah Breach Clock

**Every breach and incident-reporting deadline, the moment the incident starts.** A Forge app for Jira, Confluence and Rovo.

A company serving customers in several countries can owe breach notices to many regulators at once, most of them within **72 hours**. Orrick counted that a non-EU company may need to notify [42 EU authorities within 72 hours](https://www.orrick.com/Insights/2022/10/42-the-Answer-to-the-Number-of-Authorities-Notified-in-Cross-Border-Breaches-Dont-Panic). Teams still work this out from a spreadsheet or from one person's memory.

When a Jira incident touches personal data, or hits an organisation that must report incidents (a bank under DORA, an essential entity under NIS2, a US-listed company, a HIPAA covered entity), Breach Clock works out **which laws apply, why, and when each notice or report is due**, starts the clocks on the issue, reminds the team before each deadline, and drafts the notices in Confluence for a person to review. It never sends anything.

| | |
|---|---|
| Demo video (2:58) | https://youtu.be/Tk7kY3Xa4kU |
| Install link for judges | In the private testing instructions on Devpost (Jira and Confluence; valid through judging) |
| Open skill for any coding agent | https://github.com/codewarriorGeek/breach-clock-skill |
| Evidence for every number below | [CLAIMS.md](CLAIMS.md) |

**Checked, not claimed:** 12 of 12 deadline rules match the official law text; 13 of 14 real regulator decisions reproduced; 36 of 37 real SEC, HIPAA and NYDFS cases match the record; 5,345 engine tests and 222 app tests pass.

*Engineering aid, not legal advice.*

---

## What it does

1. **Starts the clock fail-safe.** Add the `privacy-incident` label (or report the incident through the AI agent or an MCP tool) and the clocks start at once, counted from when the issue was created. A person then confirms the affected systems and the awareness time, and the deadlines are recalculated.
2. **Says which laws apply and why.** Thirteen laws in two kinds:
   - **Privacy laws that follow the data** (EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP, California): each lists its reasons with articles (markets served, where the data is stored, where the controller is).
   - **Reporting duties that follow the organisation** (EU DORA, EU NIS2, SEC Form 8-K Item 1.05, US HIPAA for covered entities and business associates, India CERT-In, New York DFS 500.17), ticked once in the settings. They run with or without personal data, with every stage: DORA's 4-hour initial notification, 72-hour intermediate and one-month final report; NIS2's 24-hour early warning; the SEC's four business days, skipping weekends and US federal holidays. Until a person records when the incident was classified or found material, the clock counts from awareness, so it never starts late.
3. **Shows every clock with its source.** One clock per law, stage and recipient, with the deadline in the team's time zone, the official quote of the rule, its link and the date it was checked.
4. **Gets the team ready to file.** 14 plain facts merged from six notice formats, fact tasks assigned as subtasks with answers copied back with their source, a readiness score, notice drafts in Confluence (Saudi PDPL in Arabic and English), "Mark filed" with the margin recorded, and hourly reminders at 24 hours, 6 hours and overdue.
5. **Brings in the right people, from the Teamwork Graph.** Name an owner for each system in the Data Map. When an incident affects it, the panel shows the owner's Atlassian teams and their members (read from the Teamwork Graph as the signed-in user), technical fact tasks go to the owner, and one click calls the team in with a comment that mentions each person once.
6. **Keeps the breach register.** One click builds the register GDPR Art. 33(5) asks for as an unpublished Confluence draft: every incident you can see, what was owed to whom, what was filed and how early, and the check of each history.
7. **Works where people already ask.** An AI agent in Rovo handles an incident when it is assigned or when the issue moves to Notify. The same engine is exposed as MCP tools, so a developer's coding agent can ask "may support transcripts go to us-east-1?" before the code is written.

## Screenshots

From the demo site (10 and 21 Dec 2026) and the production app on a second site (20 Dec 2026). Fictional incidents created by judge mode. Full size in [gallery/](gallery/).

| | |
|---|---|
| ![Every breach deadline, on the issue](gallery/01-panel-clocks.png) **Every deadline on the issue**, with the article and the official text. | ![Why each law applies](gallery/02-laws-in-scope.png) **Why each law applies**, from the Data Map and settings. |
| ![Reporting duties with staged deadlines](gallery/03-dora-clocks.png) **Reporting duties with staged deadlines**: a DORA outage, initial notification filed early, intermediate report running. | ![A person decides what is reportable](gallery/04-dora-duties.png) **A person decides what is reportable.** Undecided counts as reportable, so no deadline is missed. |
| ![A Rovo agent that ignores planted instructions](gallery/05-agent-start.png) **The agent ignores planted instructions** and asks a person to confirm the facts. | ![Nothing changes without a person](gallery/06-agent-approve.png) **Rovo asks for approval** before the agent records anything. |
| ![Facts confirmed, deadlines set, fact tasks opened](gallery/07-agent-confirmed.png) **Facts confirmed**, deadlines set, a fact task for each gap. | ![Fact tasks quote each law](gallery/08-fact-task.png) **Fact tasks quote each law** that needs the fact. |
| ![Filing readiness at a glance](gallery/09-filing-readiness.png) **Filing readiness**: confirmed, answered, asked or missing. | ![Bilingual notice drafts in Confluence](gallery/10-notice-draft-top.png) **Bilingual notice drafts** in Confluence, never sent. |
| ![Answers flow into the draft](gallery/11-notice-draft-body.png) **Answers flow into the draft** with their source. | ![Filed early, with a full history](gallery/12-history-and-comments.png) **Filed 21h 46m early**, with the full history. |
| ![A history that shows tampering](gallery/13-history-tamper.png) **A history that shows tampering**: every step chained with SHA-256 and checked in the panel. | ![Which clocks are due soonest?](gallery/14-agent-due-soonest.png) **Ask the agent** which clocks are due soonest. |
| ![Your Data Map decides the laws](gallery/15-settings-data-map.png) **The Data Map** decides which privacy laws apply. | ![Tick the reporting duties you are under](gallery/16-settings-duties.png) **Reporting duties** ticked once per organisation, and **Judge mode**: six incidents in one click. |
| ![MCP tools for any AI client](gallery/17-mcp-transfer-check.png) **MCP tools**: check a data transfer before shipping it. | ![The right people, from the Teamwork Graph](gallery/18-response-team.png) **Response team from the Teamwork Graph**: the system's owner, the owner's teams and their members (demo site, 21 Dec 2026). |

## Try it in 5 minutes (judges)

You need a Jira Cloud site where you are a site admin and an organization admin (on a site you created yourself, you are both): Atlassian requires an organization admin to install an app that reads the Teamwork Graph. Confluence and Rovo are optional (they add the notice drafts, the breach register and the agent).

1. **Install** from the install link in the Devpost testing instructions. The dialog offers Jira and Confluence together. The path we tested is Jira first: untick Confluence, click **Install**, and if you want notice drafts open the link again and install in Confluence.
2. Go to **Jira settings > Apps > Amanah Breach Clock**. Under "Judge mode: try it in one minute", choose a project and click **Create demo incidents**.
   - Expected: six fictional incidents covering every clock state (due within 24 hours, due within 6 hours, overdue, started fail-safe and waiting for confirmation, no personal data, and a DORA payment outage with the initial notification filed and the intermediate report running), and the demo company loaded (a Riyadh fintech with customers in Saudi Arabia, the UAE and Germany and an EU e-money licence, so DORA applies).
3. Open any of the new incidents and **open the panel**: click the apps button under the issue title (the small grid icon next to **+**) and choose **Breach Clock**. The panel shows the laws, the reasons and every clock. The **Apps** section on the right shows the next deadline at a glance.
   - On the payment outage incident (no personal data), see the **EU DORA** stages: the initial notification filed 2 hours early and the intermediate report running. Click **Mark filed** on it, then scroll to **History**: the tamper check and the hash that the filing comment quotes.
   - Click **Confirm details**, change the awareness time, and watch the deadlines move.
   - Under **Filing readiness**, see the facts still missing and click **Ask for N missing fact(s)** to create a task for each.
   - Under **Response team (Teamwork Graph)**, see the owner of the affected system (judge mode names you), the owner's Atlassian teams and their members. If you are in a team with other people, **Call in the team** mentions each of them once in a comment.
4. **Draft a notice** (needs Confluence): in the settings, enter a **Confluence space key for notice drafts** and save. Then in the panel, click **Draft notice** on the EU GDPR regulator clock. Expected: an unpublished Confluence draft with the items still to complete marked.
5. **Rovo (optional)**: open Rovo chat, pick the **Breach Clock** agent and ask "Which breach clocks are due soonest?". Or assign an incident to the agent. It asks you to confirm the facts before it drafts anything. If the app is installed in both Jira and Confluence, Rovo lists one **Breach Clock** agent per installation; in Jira, use the one listed under "Other agents" (the picker may recommend the Confluence one).
6. **Practice drill (optional)**: click **Start a practice drill** for one fictional incident whose clock starts now, scored out of 100.
7. **Breach register (optional, needs Confluence and the space key from step 4)**: in the settings, click **Create breach register in Confluence**. Expected: an unpublished draft listing every incident with what was owed, what was filed and how early.

What each step should look like is in the [screenshots](#screenshots) above.

## For judges: evidence for each criterion

| Criterion | What to look at |
|---|---|
| **Technological implementation** | 9 Forge module types in one app: `jira:issuePanel`, `jira:issueContext`, `jira:adminPage`, `rovo:agent` (8 actions), `rovo:mcp` (7 tools), `action`, `trigger`, `scheduledTrigger` and `jira:entityProperty`, plus Confluence drafts through the REST API and the Teamwork Graph API (two read-only scopes, curated queries, always as the signed-in user). Runs on Atlassian: the app itself sends no data outside Atlassian (no outside services, no egress, no paid AI); an MCP client that a user connects receives the answers it asks for. A deterministic engine decides every legal outcome; the agent only calls it. MCP tools verified live through Atlassian's MCP endpoint, including the Confluence-installation case (see [How it is built](#how-it-is-built)). |
| **Design** | One panel on the issue that answers "who, why, by when" first, then the details. A judge mode that fills a site in one click. Every clock shows its source quote. Drafting is never blocked: notices can be drafted in phases, as GDPR Art. 33(4) allows. |
| **Potential impact** | Privacy leads, security teams and DPOs at companies serving several countries. Practitioners describe the same gap in public (see `research/practitioner-evidence.md`). Tested against 14 timed real enforcement decisions by EU and UK regulators (13 of 14 verdicts match) and 37 real SEC, HHS and NYDFS cases (36 of 37 match). |
| **Innovation** | Cross-jurisdiction breach clocks inside the ticket, with the law quoted on every clock. The same engine answers developers through MCP before a risky data flow is built, and opens a privacy review for the privacy team. |
| **Presentation** | A video under 3 minutes, narrated over the real app on a live site: a leaked bucket from clock to filed notice, a phishing incident handled by the agent (which ignores a planted instruction), and a payment outage under DORA. Every number in this README and the video is in [CLAIMS.md](CLAIMS.md) with the command that reproduces it. |

### Bonus prizes

- **Best Agents:** a Forge-hosted `rovo:agent` that runs a full incident response: it starts when assigned or from a workflow transition, pauses for a person to confirm the facts, passes the person's reply word for word, ignores instructions planted in ticket text, then drafts the notices and posts one comment. Its 8 actions are separate `action` modules that other agents can reuse.
- **Best app with Atlassian MCP:** a `rovo:mcp` module with 7 tools (Data Map, transfer check, laws for a system, report an incident, get a clock, list open clocks, open a privacy review), verified 7 of 7 through `mcp.atlassian.com`, plus an open `skill.md` repository that teaches any coding agent when to call them.
- **Best Marketplace app:** submitted to the Atlassian Marketplace by Awani LLC on 20 Dec 2026 and resubmitted on 21 Dec 2026 with the fixes from Atlassian's security scan, and updated on 22 Dec 2026 to version 5.0.0, the same code as the judges' app with Teamwork Graph and the breach register (app key `ai.awani.amanah.breachclock`, free, Runs on Atlassian), pending Atlassian's approval. Review ticket: https://ecosystem.atlassian.net/browse/ECOHELP-201022

A separate remote agent (`rovo:agentConnector`, in `apps/breach-agent`) shows the same response as an outside service. It is not part of the judged app, so the judged app keeps "Runs on Atlassian".

## How it is built

```
Jira issue  --label / transition / assignment-->  Forge functions  -->  engine (TypeScript, law packs)
   |                                                  |   \
   |  issue panel, admin page, reminders              |    \--> Confluence drafts (as the user)
   |                                                  |
Rovo agent (8 actions)      MCP tools (7)  <-- mcp.atlassian.com <-- any coding agent
```

- **Engine** (`engine/`): a TypeScript port of the Amanah privacy engine (built by the same developer for GitLab, Oct 2026). The six law packs are copied unchanged, with their sources. The seven reporting duties (`engine/src/regimes.json`) are new, each stage with its official quote. It decides which laws apply and computes every clock; no AI is involved in legal outcomes.
- **Forge app** (`apps/amanah-breach-clock/`): UI Kit panels, resolvers, the Rovo agent, MCP tools, the label trigger and the hourly reminder.
- **Storage**: Forge storage is the source of truth. Atlassian's MCP gateway runs the tools in the app's Confluence installation, which has its own empty storage, so every save also keeps a read-only copy in Jira: the settings in an app property only this app can read, and each incident on its own issue (only people who can see the issue can read it, indexed for JQL). No new permissions were needed.
- **Safety by design**: the agent never sends anything; drafts are unpublished; a person confirms the facts before any notice is drafted; text in tickets is treated as data, not instructions; only a person can record that an incident is major, material or not reportable.
- **A history that shows changes**: the incident history is a SHA-256 hash chain, so editing, removing or reordering a stored entry breaks every later hash and the panel says so. Each filing comment quotes the latest hash in Jira; resetting a clock keeps its history, adds a "reset" entry and posts a comment with the hash; `scripts/verify-history.mjs` checks a history offline. It shows changes to stored entries. It is not proof against a rewrite of the whole chain inside the app's storage, which is why the hash is also written to Jira comments. An optional four-eyes rule requires a second person to approve a draft before it is marked filed; the approval lapses if the draft or the facts change.
- **JQL**: `breachClockNextDue <= 1d ORDER BY breachClockNextDue` lists every incident with a notice due within a day.

## What is real and what is simulated

- **Real:** the law packs and their official sources; the deadline rules, checked against the official text on 7 Dec 2026; Jira, Confluence and Rovo on a real Atlassian Cloud site; every clock computed by the engine.
- **Simulated:** the demo incidents and the demo company are fictional. Nothing is ever sent to a regulator or to individuals: the app drafts, a person reviews and files.

## Limits (out of scope)

- **Laws covered:** the six privacy laws and seven reporting duties above. **Not covered:** other US state breach laws, other sector rules (telecom, payment card networks), UK NIS and national NIS2 variations beyond the Directive's own periods.
- **What Breach Clock does not decide:** whether an incident is major (DORA), significant (NIS2) or material (SEC). A person records that; until then the clock assumes the earliest start.
- **DORA weekend relief** (RTS 2025/301 Art. 5(4), to noon of the next working day) is not applied: it depends on the entity type and the supervisor. The clock shows the earlier deadline. **SEC ad hoc closures** (for example 24 and 26 Dec 2025) are not counted, so the SEC deadline is never later than the real one.
- **Not legal advice.** The packs summarise official sources; obligations should be confirmed with qualified counsel.
- **Awareness time** comes from a person. No clock can see that detection should have happened earlier (the one real case the engine misses, recorded in CLAIMS.md).
- **Filing** happens on the regulator's own portal. The app records that it was filed and the margin; it does not file.

## Repository

| Folder | Contents |
|---|---|
| `apps/amanah-breach-clock/` | The Forge app (judged entry) |
| `engine/` | The law engine, the six privacy law packs and the seven reporting duties |
| `apps/breach-agent/` | The separate remote agent showcase |
| `research/` | Law sources, rule quotes, real enforcement cases and their results |
| `CLAIMS.md` | Every number, with the command that reproduces it |

```bash
cd engine && npm install && npm test                      # 5,345 tests
cd ../apps/amanah-breach-clock && npm install && npm test  # 222 tests
```

## Licence

[MIT](LICENSE).
