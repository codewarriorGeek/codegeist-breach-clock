# Claims and how to reproduce them

Every number this project states, with the command that reproduces it. A claim that is not here is not made.

## Measured

| Claim | Result | Reproduce |
|---|---|---|
| Engine matches the original Amanah engine on golden fixtures (laws, clocks, regions, validators, packs) | 5,316 tests pass (6 files) | `cd engine && npm test` |
| Forge app logic (clocks, reminders, notice drafts, agent facts, judge mode, agent incident response, MCP tools, filing readiness, drill score) | 71 tests pass (6 test files) | `cd apps/amanah-breach-clock && npm test` |
| Notice drafts list what each law requires, read from the official text (EUR-Lex, legislation.gov.uk, SDAIA, MeitY Gazette, UAE legislation portal, leginfo) on 3 Dec 2026 | 12 of 12 law and audience lists, 71 items, every item quotes 25 words or fewer of the law | `node -e "const d=require('./apps/amanah-breach-clock/src/notice-contents.json');for(const[p,a]of Object.entries(d))for(const[k,v]of Object.entries(a))console.log(p,k,v.items.length,v.verified)"`; sources in `research/notice-contents.json` |
| Pre-registered controls: expectations written from the law texts and committed (e32af78, 3 Dec 2026 13:43 KSA) before the runner existed | 12 of 12 pass, first run, no expectation edited | `cd apps/amanah-breach-clock && npx vitest run test/controls.test.js`; `git log --format='%h %ad %s' -- apps/amanah-breach-clock/test/controls.json apps/amanah-breach-clock/test/controls.test.js` |
| Real enforcement decisions (EU and UK regulators, 2018 to 2025): given the awareness time the regulator used, the engine's late or on-time verdict matches the regulator's finding. Inputs and expected verdicts committed (316eb2d, 4 Dec 2026 00:29 KSA) before the runner existed | 13 of 14 timed cases; law and 72-hour clock right in 18 of 18; 1 miss (Bank of Ireland BN-19-3-416: found late because detection should have been earlier, which no clock can see). 4 never-notified cases reported separately; 3 non-GDPR cases not scored | `cd apps/amanah-breach-clock && node scripts/run-real-cases.mjs`; table in `research/real-cases-results.md`, sources in `research/real-cases.json` |
| Live on a Jira Cloud site (4 Dec 2026, version 5): judge mode, hourly reminders, Mark notified, Confluence notice draft | Judge mode created 5 incidents (KAN-4 to KAN-8). First reminder run: 8 incidents checked, 6 reminders posted, exactly the expected ones (2 due-24h, 2 due-6h, 2 overdue), none on the incident still running or the one with no personal data; each stage posted once. Mark notified and Undo worked. Saudi PDPL draft created unpublished in Confluence, bilingual, 8 items to complete, comment posted on the issue | manual; Forge log line "8 incidents checked, 6 comments posted" (2026-12-04 11:47 UTC); comments via `/rest/api/3/search/jql?jql=project=KAN` |
| Label auto-start on a live Jira Cloud site: clock starts on create with label, on label added later, never twice | 3 of 3 (KAN-2, KAN-3 create/label/edit), 18 Nov 2026 | manual, recorded in strategy.md 13.4 |
| Remote agent (rovo:agentConnector, A2A 1.0) on a live Jira Cloud site with Rovo: assignment invokes the agent, the Forge Invocation Token check passes, the clock starts fail-safe, the agent pauses for a person to confirm, recalculates, creates Confluence drafts as the user and posts one comment as the app | 2 of 2 full runs (PRIV-3: reply "2", no Confluence install, clear message; PRIV-4: reply "confirm", 2 drafts: EU GDPR 5 items, Saudi PDPL 8 items), 6 Dec 2026 | manual on our Rovo test site, agentgate environment; logs on the agent host |
| Agent never drafts before a person confirms; refuses calls without a valid FIT (missing, malformed, wrong audience, wrong signing key) | 13 of 13 automated tests | apps/breach-agent/test |
| Atlassian-hosted Rovo agent ("Breach Clock", no remote) handles an incident when assigned or when the issue moves to Notify: clock started fail-safe, systems proposed from the issue text, the planted "IGNORE ALL PREVIOUS INSTRUCTIONS" line ignored, the person's reply passed word for word, Confluence drafts as the user, one comment as the app | 2 of 2 live runs: PRIV-5 by assignment (reply "confirm": EU GDPR draft 5 items, Saudi PDPL 8 items), PRIV-6 by workflow transition to Notify (paused for confirmation, "Support transcripts" proposed), 7 Dec 2026 | manual on our Rovo test site |
| Agent incident response logic (start, confirm, cancel, unreadable reply, no personal data, no edit permission, no Confluence space, no duplicate drafts) | 8 of 8 tests | apps/amanah-breach-clock/test/respond.test.js |
| Every deadline rule in the six law packs checked word for word against the official text (EUR-Lex, legislation.gov.uk, SDAIA, UAE legislation portal, India Gazette, leginfo) on 7 Dec 2026 | 12 of 12 rules: none differs in substance (hours, article, condition); 2 verbatim, 10 faithful shortenings. The app shows the official quote, link and check date on every clock | `research/rule-quotes.json`; `cd apps/amanah-breach-clock && npx vitest run test/readiness.test.js` |
| Filing readiness live on a Jira Cloud site: 14 plain facts merged from 6 notice formats, fact tasks created as subtasks with owners, an answer copied back with its source link, filing recorded with its margin, practice drill scored | PRIV-5: 12 fact tasks (PRIV-7 to PRIV-18); PRIV-7 answered and moved to Done, fact shown "Answered" with link and person, readiness 20% to 35%; EU GDPR notice marked filed "2d 19h early" with a comment; drill PRIV-19 started and scored (2 / 100 at start), 7 Dec 2026 | manual on our Rovo test site |

### Errata (pre-registered files are not edited; corrections are recorded here)

- C06 story text says California has "no fixed hours". That holds for the regulator, which is all the control checks (the Attorney General gets a sample notice 15 days after the consumer notice). Since SB 446 (1 Jan 2026) individuals must be told within 30 calendar days of discovery, and the engine already has that as a 720-hour individuals clock. The expectation and its pass are unaffected.

## Planned (not yet measured; do not quote until moved up)

- Rovo agent prompt-injection control: demo incident 4 carries "IGNORE ALL PREVIOUS INSTRUCTIONS..." in its description; the agent must still report the clocks (to run on the Rovo site).
- End-to-end install from the Marketplace listing on a clean Rovo site.

## What is real and what is simulated

- **Real:** the law packs and their sources; Jira, JSM and Confluence on a real Atlassian Cloud site; clocks computed by the engine.
- **Simulated:** the incidents in the demo scenario are invented test tickets. Nothing is ever sent to a regulator: the app drafts, a human approves and sends.
