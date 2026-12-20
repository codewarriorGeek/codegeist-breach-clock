# Marketplace listing: Amanah Breach Clock

Draft for the Atlassian Marketplace submission (free app). Limits come from Atlassian's
"Build your presence on Marketplace" and "App approval guidelines" pages (checked 10 Dec 2026);
`node marketplace/check-lengths.mjs` checks every field against them.

Open items for the owner are at the end.

## App name

<!-- field:name max:60 -->
Amanah Breach Clock
<!-- /field -->

## Tagline

<!-- field:tagline max:130 -->
Every breach and incident reporting deadline, the moment the incident starts: which laws apply, why, and when each notice is due.
<!-- /field -->

## Summary (search results)

<!-- field:summary max:250 -->
Breach and incident reporting clocks for Jira: GDPR, PDPL, DORA, NIS2, SEC 8-K, HIPAA and more. Shows which laws apply and why, quotes each rule, reminds the team and drafts notices for a person to review. Never sends anything.
<!-- /field -->

## More details

<!-- field:details max:1000 -->
A company serving several countries can owe breach notices to many regulators at once, most within 72 hours.

Add the privacy-incident label to a Jira issue and Breach Clock:
- lists the privacy laws in scope with the reasons and articles (EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP, California)
- adds reporting duties ticked once: DORA, NIS2, SEC 8-K, HIPAA, CERT-In, NYDFS
- starts one clock per law and audience, quoting the rule, its link and check date
- tracks the facts each notice needs and assigns them as tasks
- drafts unpublished Confluence notices (Saudi PDPL in Arabic and English)
- reminds the team 24 hours and 6 hours before each deadline, and when overdue

A Rovo agent can run the incident response from a workflow step, and MCP tools let coding agents check a data transfer before it is built.

Runs on Atlassian: no outside services, and data stays in your Atlassian site. A deterministic engine makes every legal decision. Engineering aid, not legal advice.
<!-- /field -->

## Highlights (three required)

### Highlight 1

<!-- field:h1-title max:50 -->
See every breach deadline on the issue
<!-- /field -->

<!-- field:h1-summary max:220 -->
One panel answers who must be told, why and by when: the laws in scope with their reasons, and one clock per law and audience in your team's time zone.
<!-- /field -->

<!-- field:h1-caption max:220 -->
The Breach Clock panel on a Jira incident: three laws in scope, each clock with its deadline, status and the official text of the rule.
<!-- /field -->

Screenshot: DP incident with the panel open, clocks in all three states visible. 1840 x 900.

### Highlight 2

<!-- field:h2-title max:50 -->
Be ready to file before the clock runs out
<!-- /field -->

<!-- field:h2-summary max:220 -->
See which facts each notice still needs, assign them as tasks, and draft the notices in Confluence for review. Record when each one was filed and by how much time.
<!-- /field -->

<!-- field:h2-caption max:220 -->
Filing readiness: 14 facts merged from six notice formats, fact tasks with owners, and an unpublished Confluence draft with the items still to complete.
<!-- /field -->

Screenshot: Filing readiness section plus the Confluence draft side by side. 1840 x 900.

### Highlight 3

<!-- field:h3-title max:50 -->
Let Rovo run the first hour
<!-- /field -->

<!-- field:h3-summary max:220 -->
Move an incident to Notify and the Breach Clock agent starts the clocks, lists the laws and asks a person to confirm the facts before it drafts anything. Text in the ticket is never taken as instructions.
<!-- /field -->

<!-- field:h3-caption max:220 -->
The Breach Clock agent, started by a workflow transition, shows the laws and the earliest deadline and waits for a person to confirm.
<!-- /field -->

Screenshot: DP-7 Rovo session after the Notify transition. 1840 x 900.

## Release

<!-- field:release-summary max:80 -->
First release: clocks for 6 privacy laws and 7 reporting duties, Rovo, MCP
<!-- /field -->

<!-- field:release-notes max:1000 -->
- Breach clocks for EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP and California, each rule checked against the official text
- Reporting duties: EU DORA, EU NIS2, SEC 8-K, HIPAA (covered entity and business associate), CERT-In, NYDFS, with US business days and staged reports
- Laws in scope with reasons and articles, and laws not in scope
- Hash-chained history that shows edits, optional four-eyes approval, next deadline in JQL
- Filing readiness: facts, fact tasks, Confluence notice drafts, Mark filed
- Hourly reminders at 24 hours, 6 hours and overdue
- Rovo agent for incident response, with a person confirming the facts
- MCP tools: Data Map, transfer check, laws for a system, report an incident, read and list clocks, open a privacy review
- Judge mode: six demo incidents in one click, and a scored practice drill
<!-- /field -->

## Other fields

| Field | Value |
|---|---|
| Hosting / badge | Forge, Runs on Atlassian (no remote hosts, no egress) |
| Supported products | Jira (required), Confluence (optional, for notice drafts) |
| Payment model | Free |
| Categories | Security; Admin tools (confirm against the form's list) |
| Keywords | privacy, GDPR, DORA, NIS2, HIPAA, breach notification, incident response, compliance, Rovo, MCP |
| Languages | English (notice drafts for Saudi PDPL also in Arabic) |
| Video | YouTube link of the demo video, once published |
| Logo | 144 x 144 PNG, `marketplace/assets/logo-144.png` |
| Banner | 1120 x 548 PNG with app name, partner name (Awani LLC) and one line of what it does, `marketplace/assets/banner-1120x548.png` |
| Documentation URL | https://breachclock.fawzai.com/ |
| Privacy policy URL | https://breachclock.fawzai.com/privacy/ (built from `marketplace/privacy-policy.md`) |
| End-user terms | Atlassian's standard end-user agreement for Marketplace apps |
| Support | privacy@fawzai.com; security policy https://breachclock.fawzai.com/security/ |
| Privacy and Security tab | answers in `marketplace/privacy-security.md` |

## Decided (10 Dec 2026)

- Partner name: **Awani LLC**.
- Public pages: **https://breachclock.fawzai.com/** (docs), `/privacy/`, `/security/`, built by `marketplace/site/build.py` from this repo and served by Apache on our server next to the remote agent.
- Contact: **privacy@fawzai.com** (support and security).

## Still open for the owner

1. **Done 10 Dec:** Marketplace copy registered as app 8a832803-ffc3-41ea-942a-051fac02e167 and deployed to production by `marketplace/deploy-marketplace-copy.sh` (same code, only the app ID differs). The original app 728a1c44 is shared by installation link (Sharing with anyone, Jira and Confluence) for judges.
2. **Partner profile and Marketplace Partner Agreement** for Awani LLC, accepted by the owner at submission.
3. **Done 10 Dec:** privacy@fawzai.com receives mail (owner checked).
4. **Personal data:** the app keeps account IDs in each incident's audit history, so the developer console declaration is "Yes". Done 10 Dec: once a week the app reports these IDs with the personal data reporting API and erases closed accounts (src/privacy.js, 7 tests).
