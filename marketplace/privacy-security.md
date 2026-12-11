# Privacy and Security tab: draft answers

Questions from Atlassian's "Privacy and Security tab" page (checked 10 Dec 2026). Every answer
follows from the manifest (`apps/amanah-breach-clock/manifest.yml`: no remote hosts, no egress)
and from the source (`src/`: logs carry issue IDs, counts and error messages only).

| # | Question | Answer |
|---|---|---|
| 1 | Stores End-User Data outside Atlassian? | No. Forge storage, issue properties and an app property only. |
| 2 | Processes End-User Data outside Atlassian or the browser? | No. Forge functions only, no remote hosts. |
| 1b | Personal data declaration (developer console) | Yes: Atlassian account IDs in incident records (audit history; who started, confirmed, drafted, filed or answered; fact task assignees) and in the settings (privacy lead), kept in Forge storage longer than 24 hours. Once per reporting cycle (7 days) the app reports these account IDs with the personal data reporting API (`privacy.reportPersonalData` in `@forge/api`) and replaces every account Atlassian reports as closed with null, in Forge storage and in the Jira copies (src/privacy.js). |
| 3 | Logs End-User Data? | No. Logs hold issue IDs and keys, project and space keys, counts, status codes and error messages; never issue text, account IDs or other personal data. |
| 4 | Logs End-User Data outside Atlassian? | No. |
| 5 | Exposes remote REST APIs? | No. The MCP tools are served by Atlassian's MCP endpoint (rovo:mcp), not by us. |
| 6 | Shares End-User Data with third parties? | No. |
| 7 | Shares logs with End-User Data with third parties? | No. |
| 8 | Is sharing logs integral? | No. |
| 9 | Customer-managed egress at runtime? | No egress at all. |
| 10 | Data residency? | Yes. App stores End-User Data exclusively within Atlassian products and services which support data residency options. |
| 11 | Migration between residency locations? | Yes. |
| 12 | Stores End-User Data after uninstall? | No. The developer stores nothing. Atlassian deletes the app's Forge storage under its hosted storage data lifecycle (soft deleted at uninstall, then destroyed). The issue property copies (no account IDs), comments, work items and Confluence drafts the app created stay in the customer's site as customer content. |
| 13 | Custom retention period on request? | No (nothing is stored outside the customer's site). |
| 14 | Privacy enhancing technologies? | No. |
| 15 | GDPR data controller for this app? | No. |
| 16 | GDPR data processor for this app? | No: the developer receives no End-User Data. |
| 17 | CCPA business? | No. |
| 18 | CCPA service provider? | No. |
| 19 | DPA for customers? | No (no End-User Data reaches the developer). |
| 20 | Transfers EEA data outside the EEA? | No (the app does not move data; Atlassian hosts it). |
| 23 | Security contact email | privacy@fawzai.com |
| 24 | Security policy link | https://breachclock.fawzai.com/security/ |
| 25 | CAIQ Lite completed? | No. |
| 26 | Full disk encryption outside Atlassian? | Not applicable: nothing stored outside Atlassian. |
| 27 | Accesses PATs, passwords or shared secrets? | No. |
| 30 | Compliance certifications? | No. |
| 31 | Privacy policy link | https://breachclock.fawzai.com/privacy/ |

## Scope justifications (asked at submission)

| Scope | Why |
|---|---|
| `storage:app` | Keeps incident records, clocks and settings in Forge storage. |
| `read:jira-work` | Reads incident issues (summary, description, labels, dates) to work out the laws and clocks, and searches open incidents for reminders and the agent. |
| `write:jira-work` | Posts reminder and response comments, saves the incident copy as an issue property, creates fact tasks, demo incidents and privacy reviews when a user asks. |
| `read:space:confluence` | Finds the Confluence space the admin chose for notice drafts. |
| `write:page:confluence` | Creates unpublished notice drafts for a person to review. |
| `read:app-data:jira` | Reads the app's own settings copy (a Jira app property), so the MCP tools give the same answers from the Confluence installation. |
| `write:app-data:jira` | Saves and updates that settings copy. |
| `report:personal-data` | Reports the account IDs the app stores to Atlassian's personal data reporting API once per cycle, so closed accounts can be erased. |

Remote hosts: none.
