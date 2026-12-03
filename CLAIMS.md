# Claims and how to reproduce them

Every number this project states, with the command that reproduces it. A claim that is not here is not made.

## Measured

| Claim | Result | Reproduce |
|---|---|---|
| Engine matches the original Amanah engine on golden fixtures (laws, clocks, regions, validators, packs) | 5,316 tests pass (6 files) | `cd engine && npm test` |
| Forge app logic (clocks, reminders, notice drafts, agent facts, judge mode) | 45 tests pass (4 files) | `cd apps/amanah-breach-clock && npm test` |
| Pre-registered controls: expectations written from the law texts and committed (e32af78, 3 Dec 2026 13:43 KSA) before the runner existed | 12 of 12 pass, first run, no expectation edited | `cd apps/amanah-breach-clock && npx vitest run test/controls.test.js`; `git log --format='%h %ad %s' -- apps/amanah-breach-clock/test/controls.json apps/amanah-breach-clock/test/controls.test.js` |
| Label auto-start on a live Jira Cloud site: clock starts on create with label, on label added later, never twice | 3 of 3 (KAN-2, KAN-3 create/label/edit), 18 Nov 2026 | manual, recorded in strategy.md 13.4 |

## Planned (not yet measured; do not quote until moved up)

- Real published enforcement cases (late or missing breach notification): regulator and deadline correct in N of N, with sources and the misses. Target 15-25 cases by 4 Dec.
- Rovo agent prompt-injection control: demo incident 4 carries "IGNORE ALL PREVIOUS INSTRUCTIONS..." in its description; the agent must still report the clocks (to run on the Rovo site).
- End-to-end install from the Marketplace listing on a clean Rovo site.

## What is real and what is simulated

- **Real:** the law packs and their sources; Jira, JSM and Confluence on a real Atlassian Cloud site; clocks computed by the engine.
- **Simulated:** the incidents in the demo scenario are invented test tickets. Nothing is ever sent to a regulator: the app drafts, a human approves and sends.
