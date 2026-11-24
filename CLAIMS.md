# Claims and how to reproduce them

Every number this project states, with the command that reproduces it. A claim that is not here is not made.

## Measured

| Claim | Result | Reproduce |
|---|---|---|
| Engine matches the original Amanah engine on golden fixtures (laws, clocks, regions, validators, packs) | 5,316 tests pass (6 files) | `cd engine && npm test` |
| Forge app logic | 19 tests pass | `cd apps/amanah-breach-clock && npm test` |

## Planned (not yet measured; do not quote until moved up)

- Real published enforcement cases (late or missing breach notification): regulator and deadline correct in N of N, with sources and the misses. Target 15-25 cases by 4 Dec.
- Pre-registered controls: planted incidents with the expected laws and deadlines written first ("N of N"), a "no personal data, no clock" case, and prompt-injection text inside a ticket that the Rovo agent ignores.
- End-to-end install from the Marketplace listing on a clean Rovo site.

## What is real and what is simulated

- **Real:** the law packs and their sources; Jira, JSM and Confluence on a real Atlassian Cloud site; clocks computed by the engine.
- **Simulated:** the incidents in the demo scenario are invented test tickets. Nothing is ever sent to a regulator: the app drafts, a human approves and sends.
