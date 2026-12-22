# Devpost submission draft (Codegeist 2026)

**Video link (2:58 cut with the Teamwork Graph scene, uploaded Public on YouTube 21 Dec 2026 as the rules require; it replaces the 2:56 cut of 19 Dec):** https://youtu.be/Tk7kY3Xa4kU

Paste into the Devpost form section by section. Every number is in CLAIMS.md. Items in [brackets]
are filled in on the day. Topical hook: the AEPD press note of 15 Dec 2026 (read at the source on 20 Dec). No em dashes; say "AI agent", never a model or vendor name.

---

## Project name

Amanah Breach Clock

## Elevator pitch (200 characters)

When a Jira incident starts, Amanah Breach Clock shows which laws apply (GDPR, Gulf PDPL, DORA, NIS2, SEC 8-K, HIPAA...), why, and when each notice is due, then gets the team ready to file.

## Category

Apps for Business Teams (the category text names legal teams)

---

## Inspiration

I am a developer in Saudi Arabia. Here, a company with customers at home, in GCC countries such as the UAE, and in Europe, Asia and North America is very much relevant. Take the demo company in this entry (fictional): a fintech in Riyadh with customers in Saudi Arabia, the UAE and Germany. It answers to Saudi PDPL, UAE PDPL and GDPR at the same time, and one of its notices has to be written in Arabic. When a bucket leaks at night, three laws apply and two regulators are owed a notice within 72 hours, before anyone has looked up which laws apply.

A second example, also fictional: an Umrah booking company in Makkah. More than 19.5 million pilgrims came to Saudi Arabia from abroad in 2025 (Pilgrim Experience Program annual report), so companies like it hold passport and contact details of people from many countries. If its pilgrims come from the United Kingdom, France and India, one leaked booking table puts it under Saudi PDPL, UK GDPR and EU GDPR at once, each with 72 hours to a different regulator, and under India's DPDP once its duties start (expected May 2027).

I found no Jira app that runs breach clocks for the Gulf laws (a Marketplace search for "PDPL" returned no apps on 20 Dec 2026).

Regulators punish the missed clock, not only the breach. The Dutch regulator fined Booking.com EUR 475,000 for reporting 22 days late. In July 2026 Austria's financial regulator fined a bank for "several delayed initial and intermediate reports" under DORA, the only DORA late-reporting decision we found: the staged deadlines are now enforced too.

The volume is rising too. On 15 December 2026 Spain's data protection authority (AEPD) said it had received more than 7,500 breach notifications in the last 12 months, against 2,765 in 2025, and 1,576 in October 2026 alone, more than five times the figure for October 2025.

Most privacy laws give 72 hours from the moment you become aware. A company with customers in several countries can owe notices to several regulators at once, each with its own article, recipient and wording. Orrick counted that a non-EU company may need to notify 42 EU authorities within 72 hours. Teams still work this out from a spreadsheet, or from one person's memory, at the worst possible moment.

I had already built Amanah, a jurisdiction-aware privacy engine (October 2026, MIT). Codegeist was the chance to put it where incidents actually live: in Jira, next to the ticket.

## What it does

1. **Starts the clock fail-safe.** Add the `privacy-incident` label, report the incident through the Rovo agent or an MCP tool, and the clocks start at once, counted from when the issue was created. A person then confirms the affected systems and the awareness time, and every deadline is recalculated.
2. **Says which laws apply and why: 13 laws, two kinds.** Reporting duties that follow the organisation, ticked once in the settings: EU DORA (4-hour initial notification, 72-hour intermediate, one-month final report), EU NIS2 (24-hour early warning, 72-hour notification, final report), SEC Form 8-K Item 1.05 (four business days, skipping weekends and US federal holidays), US HIPAA (60 days; HHS and media by the number of people), India CERT-In (6 hours) and New York DFS 500.17 (72 hours). They run with or without personal data, and only a person can record that an incident is major, material or not reportable; until then the clock counts from awareness. And privacy laws that follow the data, from six law packs: EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP and California. Each law in scope lists its reasons with articles: the markets you serve, where the affected system's data is stored (from your Data Map), where the controller is established. Laws not in scope are listed too.
3. **Shows every clock with its source.** One clock per law, stage and recipient, with the deadline in your time zone, UTC and the Hijri date, the official quote of the rule, its link and the date it was checked.
4. **Gets the team ready to file.**
   - Filing readiness: the facts every notice needs, merged into one list, each marked confirmed, answered, asked or missing.
   - One click opens a fact task for each missing fact: technical facts go to the owner of the affected system, legal and communication facts to the privacy lead. Each task quotes what each law asks for. When the task is done, the answer is copied into the record with a link back, every notice drafted from then on includes it, and older drafts are flagged out of date.
   - Notice drafts in Confluence, unpublished and headed "Draft for review. Not sent." Saudi PDPL drafts are in Arabic and English.
   - "Mark filed" records who filed and how early ("21h 46m early"); reminders for that notice stop.
   - Hourly reminders at 24 hours, 6 hours and overdue. Every step goes into the incident's history.
5. **An AI agent for the first hour.** Assign the incident to the Breach Clock agent in Rovo, or let the workflow call it when the issue moves to Notify. It starts the response, shows the laws and deadlines, and asks a person to confirm the facts. Rovo asks for approval before the agent records anything. Then it opens the fact tasks and drafts the notices.
6. **Privacy for developers, before code ships.** The same engine is exposed as 7 MCP tools. A coding agent can ask "may support transcripts go to us-east-1 for AI summaries?" and get each law's answer with fixes, or open a privacy review for the privacy team.
7. **Brings in the right people, from the Teamwork Graph.** Name an owner for each system in the Data Map. When an incident affects that system, the panel shows the owner's Atlassian teams and their members, read from the Teamwork Graph as the signed-in user, and one click calls the team in with a comment that mentions each person once.
8. **Keeps the breach register.** GDPR Art. 33(5) asks you to document every breach, notified or not. One click builds that register as an unpublished Confluence draft: each incident, what was owed to whom, what was filed and how early, and the check of its history.

The app never sends anything to a regulator or to individuals. It is an engineering aid, not legal advice.

## How we built it

- **Forge app, Runs on Atlassian.** No outside services, no data egress, no paid AI. Modules: `jira:issuePanel`, `jira:issueContext`, `jira:adminPage`, `rovo:agent` (8 actions), `rovo:mcp` (7 tools), `action`, `trigger`, `scheduledTrigger` and `jira:entityProperty`, plus Confluence drafts through the REST API. The Teamwork Graph is read through its API with two read-only scopes, always as the signed-in user.
- **A deterministic engine decides every legal outcome.** The law packs, regions and deadline rules were ported from Amanah to JavaScript and checked against the original on golden fixtures (5,345 tests). The AI agent only calls the engine's actions; its instructions forbid it to compute or round a deadline, and text inside tickets is treated as data, not instructions.
- **Rules checked against the law.** All 12 deadline rules were compared word for word with the official texts (EUR-Lex, legislation.gov.uk, SDAIA, the UAE legislation portal, the India Gazette, leginfo): none differs in substance. Each clock shows its quote.
- **Tested against real enforcement.** We collected 21 rulings on breach notification from 15 regulator decisions and ran the 14 timed ones through the engine: 13 of 14 verdicts match the regulator's. For the new reporting duties we collected 45 real dated cases (27 SEC 8-K filings, 8 HIPAA actions by HHS, 10 NYDFS orders) and scored the 37 with published dates: 36 of 37 match the record, including the exact due date HHS itself stated in one case. Both misses are cases where the regulator said the breach should have been noticed earlier, which no clock can see.
- **Pre-registered controls.** 12 expected results were written from the law texts and committed before the test runner existed. 12 of 12 pass on the first run, no expectation edited.
- **Storage that works across installations.** Atlassian's MCP gateway runs the tools in the app's Confluence installation, which has its own empty storage. Every save therefore keeps a read-only copy in Jira (an app property for the settings, an indexed issue property for each incident), so the tools answer the same everywhere. Verified 7 of 7 tools live through mcp.atlassian.com.
- **Personal data handled properly.** The history keeps Atlassian account IDs only. Once a week the app reports them with Forge's personal data reporting API and erases any account Atlassian reports as closed.
- **Reporting duties checked the same way.** 41 rules for DORA, NIS2, SEC 8-K, HIPAA, CERT-In and NYDFS were compared word for word with the official texts (EUR-Lex, sec.gov and eCFR, CERT-In, DFS): 0 mismatches. Notice drafts list what each report must contain, from the same texts. 12 more controls were registered before their runner: all 12 registered deadlines match; one control listed 3 of DORA's 4 duties (the Art. 19(3) notice to clients was found in the word-for-word check), so it is reported as 11 of 12 as registered, with the difference in CLAIMS.md.
- **A history that shows changes.** The incident history is a SHA-256 hash chain: editing, removing or reordering a stored entry breaks it and the panel says so. Filing comments quote the latest hash in Jira, resetting a clock keeps its history and leaves a comment, and a script checks a history offline. An optional four-eyes rule needs a second person to approve a draft before it is marked filed. The next deadline is indexed for JQL (`breachClockNextDue <= 1d`).
- **222 app tests** cover clocks, reminders, drafts, the agent's incident response (including refusing unclear replies), MCP tools, readiness, the drill score, storage copies (including forged copies), closed-account erasure, clock resets, hostile ticket titles, the response team, the breach register, settings changes and closed tickets.

## How it meets the technology requirement

A Forge app for Jira and Confluence with a Rovo agent and an MCP server, which reads the Teamwork Graph, built during the hackathon. Reused: the law packs and engine logic from my Amanah project (October 2026, MIT), ported to JavaScript. All Forge code, the panel, the agent, the MCP tools, readiness, drafting, reminders and the judge mode were written in November and December 2026.

**What existed before, and what was built during the submission period.** Before: the six privacy law packs and the engine's logic, in my open-source Amanah project (October 2026). Built during Codegeist: the port of that engine, the whole Forge app (issue panel, sidebar, settings, label trigger, hourly reminders), the Rovo agent and its incident response, the seven MCP tools, filing readiness and fact tasks, the Teamwork Graph response team, the breach register, Confluence notice drafts in English and Arabic, the practice drill, the seven reporting duties (EU DORA, EU NIS2, SEC 8-K, HIPAA, India CERT-In, NYDFS) with business-day and staged clocks, the tamper-evident history, four-eyes approval, closed-account erasure, and all the validation against law texts and real cases.

## Challenges we ran into

- **The MCP gateway and two installations.** Tools ran in the Confluence installation with empty storage. Fix: copies in Jira that both installations can read, with no new permissions.
- **One app cannot hold both an agent connector and MCP tools.** Forge rejects the combination, so the judged app uses a Forge-hosted agent and keeps Runs on Atlassian; a separate remote agent shows the same flow as an outside service.
- **"When did you become aware?"** Regulators sometimes count from when you should have known. The clock starts fail-safe at issue creation and asks a person to confirm, rather than trusting a later date.
- **Keeping AI away from legal decisions.** The agent passes the person's reply word for word to the engine, and a demo incident carries a planted "ignore all previous instructions" line that it must ignore.
- **Time zones and the Hijri calendar** for Gulf teams, in every clock and draft.

## Accomplishments that we're proud of

- Every deadline on screen carries its source: article, official quote, link and check date.
- 13 of 14 real regulator verdicts reproduced, plus 36 of 37 real SEC, HIPAA and NYDFS cases; 53 of 53 rules checked word for word against the law; pre-registered controls 12 of 12 (privacy) and 11 of 12 (reporting duties, all deadlines match).
- Bilingual Arabic and English notices with Hijri dates.
- A judge mode that fills a site with six incidents in every clock state, including a DORA payment outage mid-way through its reports, in one click.
- 13 laws in one panel, from Riyadh and Bengaluru to Frankfurt, New York and Washington, each with its official quote.

**What is real and what is sample data.** Real: the law texts and their quotes, the 51 scored enforcement cases and filings, the test counts, and the runs on live Atlassian Cloud sites (Jira, Confluence, Rovo and the MCP endpoint). Sample data: the demo company and the six demo incidents are invented. Nothing is ever sent to a regulator: the app drafts, and a person approves and files.

## What we learned

The hard part of breach response is not writing the notice; it is knowing, in the first hour, whose clock is running and which facts you still lack. Putting that in the ticket, with sources, is what makes it trustworthy enough to act on.

## What's next for Amanah Breach Clock

- US state breach laws, UK NIS, national NIS2 variations, and data-subject request clocks.
- A team-wide clock board.
- Atlassian Marketplace: listing submitted by Awani LLC on 20 Dec 2026, resubmitted on 21 Dec 2026 with the fixes from Atlassian's security scan, and updated on 22 Dec 2026 to version 5.0.0, which has every feature shown here, including Teamwork Graph and the breach register; pending Atlassian's approval (review ticket ECOHELP-201022). Free, Runs on Atlassian.

## Built with

forge, jira, confluence, rovo, rovo-agents, rovo-mcp, teamwork-graph, javascript, react, forge-ui-kit, forge-storage, vitest

## Who it is for, and price

Privacy leads, DPOs and security teams at companies serving customers in several countries: for example a Riyadh fintech with customers in Saudi Arabia, the UAE and Germany (the demo company). Free today; source code under the MIT License.

**Planned price** (after the hackathon, through Atlassian's own billing): free for sites of up to 10 users; larger sites pay USD 1.50 per user per month for the first 100 users, USD 1.00 for the next 150, USD 0.50 up to 1,000 and USD 0.25 above. A 100-person company pays USD 150 a month; a 1,000-person company about USD 675. That sits in the range of established compliance apps on the Marketplace (USD 1.20 to 1.80 per user at 100 users, public price lists read 19 Dec 2026) and under a third of the one other breach-reporting app's entry price (USD 4.90). Atlassian bills for every user on the site, not only the privacy team, so the price per user has to stay low. The buyer is the privacy or security lead, and the comparison they make is a missed deadline: Booking.com paid EUR 475,000 for a late notice.

---

## Testing instructions for judges

You need a Jira Cloud site where you are a site admin and an organization admin (on a site you created yourself, you are both). Atlassian requires an organization admin to install an app that reads the Teamwork Graph. Confluence and Rovo are optional.

1. Install from this link: [JUDGES' INSTALL LINK, pasted into the private testing instructions only]. The dialog offers Jira and Confluence together. The path we tested is Jira first: untick Confluence, click Install, and for notice drafts open the link again and install in Confluence.
2. Go to **Jira settings > Apps > Amanah Breach Clock**. Under "Judge mode: try it in one minute", choose a project and click **Create demo incidents**. Expected: six fictional incidents, one in each clock state (one is a DORA payment outage with the initial notification filed and the intermediate report running), and the demo company loaded.
3. Open any new incident and open the panel: click the apps button under the issue title (the small grid icon next to **+**) and choose **Breach Clock**. Expected: the laws, the reasons, and every clock with its quote. The **Apps** section on the right shows the next deadline.
3a. Open the payment outage incident (no personal data). Expected: the EU DORA stages, with the initial notification filed 2 hours early and the intermediate report running. Click **Mark filed** on it and scroll to **History**. Expected: "Tamper check passed", 2 chained entries, and a comment on the issue that quotes the same hash.
4. Under **Filing readiness**, click **Ask for N missing fact(s)**. Expected: one task per fact. Technical facts go to the owner of the affected system and the rest to the privacy lead; in judge mode both are you. Below the list, **Response team (Teamwork Graph)** shows the owner's Atlassian teams and their members. Add a comment to one task and move it to Done: the answer appears in the readiness list.
5. Confluence: enter a space key under **Confluence space key for notice drafts** in the settings and save. Then click **Draft notice** on a clock. Expected: an unpublished draft with the gaps marked [To complete].
6. Rovo: on the phishing demo incident, click **Start work** under Agent sessions and pick **Breach Clock**. Expected: it lists the laws and deadlines, ignores the planted instruction in the description, and asks you to confirm the facts. Reply "confirm" and approve.
7. Optional: **Start a practice drill** in the settings, scored out of 100. With a space key saved (step 5), **Create breach register in Confluence** in the settings builds the breach register as an unpublished draft.

Video: https://youtu.be/Tk7kY3Xa4kU . Source code and evidence: https://github.com/codewarriorGeek/codegeist-breach-clock . Every number: CLAIMS.md. App ID: ari:cloud:ecosystem::app/728a1c44-54a2-4909-bd25-e1937d6d1c5e

---

## Bonus prize write-ups

**Best Rovo agent.** A Forge-hosted `rovo:agent` runs a full first-hour incident response. It starts when assigned or from a workflow transition, shows the laws and deadlines from the engine, pauses for a person to confirm the facts, passes the person's reply word for word, ignores instructions planted in ticket text, then opens fact tasks and drafts the notices. Rovo asks for approval before every update. Its 8 actions are separate `action` modules that other agents can reuse.

**Best app with Atlassian MCP.** A `rovo:mcp` module with 7 tools: Data Map, transfer check, laws for a system, report an incident, get a clock, list open clocks, open a privacy review. Verified 7 of 7 through mcp.atlassian.com on a live site, including the case where the gateway runs the tools in the Confluence installation. An open skill repository (github.com/codewarriorGeek/breach-clock-skill) teaches any coding agent when to call them.

**Best Marketplace app.** Submitted to the Marketplace by Awani LLC on 20 Dec 2026 and resubmitted on 21 Dec 2026 with the fixes from Atlassian's security scan (app key ai.awani.amanah.breachclock, free, Runs on Atlassian), and updated on 22 Dec 2026 to version 5.0.0: the same code as the judges' app, with Teamwork Graph and the breach register. Review ticket: https://ecosystem.atlassian.net/browse/ECOHELP-201022
