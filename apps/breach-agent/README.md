# Amanah Breach Clock: remote agent

The Jira agent behind **Breach Clock Agent** (`rovo:agentConnector` in `apps/amanah-breach-clock/manifest.yml`). People assign an incident to it, @mention it, or attach it to a workflow step. Jira sends the task here over A2A 1.0 JSON-RPC (streaming), and the agent:

1. reads the issue as the invoking user, and the Breach Clock settings and incident from Forge storage (app system token, Forge KVS REST API);
2. starts the clock fail-safe if none runs (counted from issue creation);
3. streams the laws in scope and why, from the deterministic engine (`engine/`);
4. pauses (`input-required`) until a person confirms the affected systems and the time of awareness; the reply is parsed by fixed rules (`src/reply.js`);
5. shows every deadline, drafts the regulator notices as unpublished Confluence drafts as the user, posts one comment for the team as the app, and completes.

No language model runs here, so text in a ticket cannot steer the agent. Task state is in memory only; nothing about an incident is stored on the agent host, and logs hold ids and outcomes, never issue text or tokens.

## Run and test

```
npm install
npm test                      # 13 tests: reply parsing, FIT checks, full HTTP runs against a fake Atlassian
FORGE_APP_ID=<uuid> npm start # listens on 127.0.0.1:3932
deploy/deploy.sh              # tests, build with the shared engine, ship to the host, restart, health check
```

Deploying the Forge app needs `REMOTE_BASE_URL` set to the agent's public HTTPS address.

## Notes from the live tests (6 Dec 2026)

- Install the app in **Jira before Confluence** on a site. With Confluence installed last, Forge sent the agent the Confluence installation's tokens, which cannot read Jira or the Jira installation's storage.
- A new installation's agent account appears in the assignee list a few minutes after install.

## Credits

The A2A server wiring follows Atlassian's [explore-forge-remote-agent](https://github.com/atlassian-labs/explore-forge-remote-agent) sample (Apache-2.0). Uses [@a2a-js/sdk](https://github.com/a2aproject/a2a-js) (Apache-2.0), Express (MIT) and jose (MIT).
