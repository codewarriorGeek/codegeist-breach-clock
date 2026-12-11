# Devpost submission draft (Codegeist 2026)

Paste into the Devpost form section by section. Every number is in CLAIMS.md. Items in [brackets]
are filled in on the day: the video link (by 19 Dec), the Marketplace link (by 15 Dec), the
topical hook (checked on 19 Dec). No em dashes; say "AI agent", never a model or vendor name.

---

## Project name

Amanah Breach Clock

## Elevator pitch (200 characters)

When a Jira incident touches personal data, Breach Clock tells you which privacy laws apply, why, and when each notice is due, then gets the team ready to file. Runs on Atlassian.

## Category

Apps for Business Teams (the category text names legal teams)

---

## Inspiration

In 2020 the Dutch regulator fined Booking.com EUR 475,000 for reporting a data breach 22 days late. The breach itself was not the costly part; the missed clock was.

Most privacy laws give 72 hours from the moment you become aware. A company with customers in several countries can owe notices to several regulators at once, each with its own article, recipient and wording, and the clock starts before anyone has looked up which laws apply. Orrick counted that a non-EU company may need to notify 42 EU authorities within 72 hours. Teams still work this out from a spreadsheet, or from one person's memory, at the worst possible moment.

I am a developer in Madinah. My customers' world is the Gulf plus Europe: Saudi PDPL, UAE PDPL and GDPR at the same time. I had already built Amanah, a jurisdiction-aware privacy engine (October 2026, MIT). Codegeist was the chance to put it where incidents actually live: in Jira, next to the ticket.

[TOPICAL HOOK, one line, a breach or regulator action in the news in December 2026, checked on 19 Dec]

## What it does

1. **Starts the clock fail-safe.** Add the `privacy-incident` label, report the incident through the Rovo agent or an MCP tool, and the clocks start at once, counted from when the issue was created. A person then confirms the affected systems and the awareness time, and every deadline is recalculated.
2. **Says which laws apply and why.** Six law packs: EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP and California. Each law in scope lists its reasons with articles: the markets you serve, where the affected system's data is stored (from your Data Map), where the controller is established. Laws not in scope are listed too.
3. **Shows every clock with its source.** One clock per law and audience (regulator, individuals), with the deadline in your time zone, UTC and the Hijri date, the official quote of the rule, its link and the date it was checked.
4. **Gets the team ready to file.**
   - Filing readiness: the facts every notice needs, merged into one list, each marked confirmed, answered, asked or missing.
   - One click opens a fact task for each missing fact, assigned to the privacy lead. Each task quotes what each law asks for. When the task is done, the answer is copied into the record with a link back, every notice drafted from then on includes it, and older drafts are flagged out of date.
   - Notice drafts in Confluence, unpublished and headed "Draft for review. Not sent." Saudi PDPL drafts are in Arabic and English.
   - "Mark filed" records who filed and how early ("21h 46m early"); reminders for that notice stop.
   - Hourly reminders at 24 hours, 6 hours and overdue. Every step goes into the incident's history.
5. **An AI agent for the first hour.** Assign the incident to the Breach Clock agent in Rovo, or let the workflow call it when the issue moves to Notify. It starts the response, shows the laws and deadlines, and asks a person to confirm the facts. Rovo asks for approval before the agent records anything. Then it opens the fact tasks and drafts the notices.
6. **Privacy for developers, before code ships.** The same engine is exposed as 7 MCP tools. A coding agent can ask "may support transcripts go to us-east-1 for AI summaries?" and get each law's answer with fixes, or open a privacy review for the privacy team.

The app never sends anything to a regulator or to individuals. It is an engineering aid, not legal advice.

## How we built it

- **Forge app, Runs on Atlassian.** No outside services, no data egress, no paid AI. Modules: `jira:issuePanel`, `jira:issueContext`, `jira:adminPage`, `rovo:agent` (8 actions), `rovo:mcp` (7 tools), `action`, `trigger`, `scheduledTrigger` and `jira:entityProperty`, plus Confluence drafts through the REST API.
- **A deterministic engine decides every legal outcome.** The law packs, regions and deadline rules were ported from Amanah to JavaScript and checked against the original on golden fixtures (5,316 tests). The AI agent only calls the engine's actions; its instructions forbid it to compute or round a deadline, and text inside tickets is treated as data, not instructions.
- **Rules checked against the law.** All 12 deadline rules were compared word for word with the official texts (EUR-Lex, legislation.gov.uk, SDAIA, the UAE legislation portal, the India Gazette, leginfo): none differs in substance. Each clock shows its quote.
- **Tested against real enforcement.** We collected 21 rulings on breach notification from 15 regulator decisions and ran the 14 timed ones through the engine: 13 of 14 verdicts match the regulator's. The miss is a case where the regulator said the breach should have been detected earlier.
- **Pre-registered controls.** 12 expected results were written from the law texts and committed before the test runner existed. 12 of 12 pass on the first run, no expectation edited.
- **Storage that works across installations.** Atlassian's MCP gateway runs the tools in the app's Confluence installation, which has its own empty storage. Every save therefore keeps a read-only copy in Jira (an app property for the settings, an indexed issue property for each incident), so the tools answer the same everywhere. Verified 7 of 7 tools live through mcp.atlassian.com.
- **Personal data handled properly.** The history keeps Atlassian account IDs only. Once a week the app reports them with Forge's personal data reporting API and erases any account Atlassian reports as closed.
- **89 app tests** cover clocks, reminders, drafts, the agent's incident response (including refusing unclear replies), MCP tools, readiness, the drill score, storage copies (including forged copies) and closed-account erasure.

## How it meets the technology requirement

A Forge app for Jira and Confluence with a Rovo agent and an MCP server, built during the hackathon. Reused: the law packs and engine logic from my Amanah project (October 2026, MIT), ported to JavaScript. All Forge code, the panel, the agent, the MCP tools, readiness, drafting, reminders and the judge mode were written in November and December 2026.

## Challenges we ran into

- **The MCP gateway and two installations.** Tools ran in the Confluence installation with empty storage. Fix: copies in Jira that both installations can read, with no new permissions.
- **One app cannot hold both an agent connector and MCP tools.** Forge rejects the combination, so the judged app uses a Forge-hosted agent and keeps Runs on Atlassian; a separate remote agent shows the same flow as an outside service.
- **"When did you become aware?"** Regulators sometimes count from when you should have known. The clock starts fail-safe at issue creation and asks a person to confirm, rather than trusting a later date.
- **Keeping AI away from legal decisions.** The agent passes the person's reply word for word to the engine, and a demo incident carries a planted "ignore all previous instructions" line that it must ignore.
- **Time zones and the Hijri calendar** for Gulf teams, in every clock and draft.

## Accomplishments that we're proud of

- Every deadline on screen carries its source: article, official quote, link and check date.
- 13 of 14 real regulator verdicts reproduced; 12 of 12 rules checked against the law; 12 of 12 pre-registered controls.
- Bilingual Arabic and English notices with Hijri dates.
- A judge mode that fills a site with five incidents in every clock state, in one click.

## What we learned

The hard part of breach response is not writing the notice; it is knowing, in the first hour, whose clock is running and which facts you still lack. Putting that in the ticket, with sources, is what makes it trustworthy enough to act on.

## What's next for Amanah Breach Clock

- More law packs (NIS2, HIPAA, US state laws) and data-subject request clocks.
- A team-wide clock board.
- Marketplace listing [link when approved; submitted by 15 Dec 2026].

## Built with

forge, jira, confluence, rovo, rovo-agents, rovo-mcp, javascript, react, forge-ui-kit, forge-storage, vitest

## Who it is for, and price

Privacy leads, DPOs and security teams at companies serving customers in several countries: for example a Riyadh fintech with customers in Saudi Arabia, the UAE and Germany (the demo company). Free on the Atlassian Marketplace; source code under the MIT License.

---

## Testing instructions for judges

You need a Jira Cloud site where you are a site admin. Confluence and Rovo are optional.

1. Install from the install link (in the README). For Confluence drafts, install it in Jira first, then in Confluence.
2. Go to **Jira settings > Apps > Amanah Breach Clock**. Under "Judge mode: try it in one minute", choose a project and click **Create demo incidents**. Expected: five fictional incidents, one in each clock state, and the demo company loaded.
3. Open any new incident and click the **Breach Clock** app button under the title to add the panel. Expected: the laws, the reasons, and every clock with its quote. The sidebar shows the next deadline.
4. Under **Filing readiness**, click **Ask for N missing fact(s)**. Expected: one task per fact, assigned to the privacy lead. Add a comment to one task and move it to Done: the answer appears in the readiness list.
5. Confluence: enter a space key under **Confluence space key for notice drafts** in the settings and save. Then click **Draft notice** on a clock. Expected: an unpublished draft with the gaps marked [To complete].
6. Rovo: on the phishing demo incident, click **Start work** under Agent sessions and pick **Breach Clock**. Expected: it lists the laws and deadlines, ignores the planted instruction in the description, and asks you to confirm the facts. Reply "confirm" and approve.
7. Optional: **Start a practice drill** in the settings, scored out of 100.

Video: [link]. Source code and evidence: [GitHub link if public, else "available on request"]. Every number: CLAIMS.md.

---

## Bonus prize write-ups

**Best Rovo agent.** A Forge-hosted `rovo:agent` runs a full first-hour incident response. It starts when assigned or from a workflow transition, shows the laws and deadlines from the engine, pauses for a person to confirm the facts, passes the person's reply word for word, ignores instructions planted in ticket text, then opens fact tasks and drafts the notices. Rovo asks for approval before every update. Its 8 actions are separate `action` modules that other agents can reuse.

**Best app with Atlassian MCP.** A `rovo:mcp` module with 7 tools: Data Map, transfer check, laws for a system, report an incident, get a clock, list open clocks, open a privacy review. Verified 7 of 7 through mcp.atlassian.com on a live site, including the case where the gateway runs the tools in the Confluence installation. An open skill repository (github.com/codewarriorGeek/breach-clock-skill) teaches any coding agent when to call them.

**Best Marketplace app.** Listed by Awani LLC, free, Runs on Atlassian. [Marketplace link]
