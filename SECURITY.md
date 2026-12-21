# Security policy

## Reporting a vulnerability

Email privacy@fawzai.com with the steps to reproduce. We acknowledge within 2 working days and give an
assessment within 5 working days. Please do not open a public issue for a security problem.

Fix targets follow Atlassian's Security Bug Fix Policy for cloud apps: critical within 10 days, high
within 4 weeks, medium within 12 weeks, low within 25 weeks.

If a security incident affects customer data or the app, we notify Atlassian within 24 hours and tell
affected customers without undue delay.

## How the app is built to limit risk

- Runs on Atlassian: Forge functions only, no remote hosts, no egress, no outside services. (A separate,
  optional remote agent in the source repository is a showcase only and is not part of the app.)
- Least scopes: Forge storage, read and write Jira work, read and write the app's own Jira app property,
  read Confluence spaces, write Confluence pages, personal data reporting (so closed accounts can
  be erased), and two read-only Teamwork Graph scopes (the teams a person is in and a team's members).
- The Teamwork Graph is only read, always as the signed-in user, so each person sees only the teams
  and members they may see. Nothing is written to it. People who can see an incident see the owner of
  its affected systems and that owner's teams; calling the team in posts one internal comment, at most
  once every 15 minutes.
- Every change a person or the agent makes checks, as that person, that they may edit the issue. The check is made by issue ID, the same ID the record is stored under. Reading a clock checks that the person may see the issue.
- Settings are read and changed only by Jira administrators: the app checks the caller's own administrator permission on every call and does not rely on which screen the call came from. Issue screens receive only the settings they need (no contact details or space key); system owners are shown only on incidents that affect their system.
- The demo loader never replaces a site's own settings without an explicit yes, and backs them up first.
- Settings changes do not change an incident silently. An incident whose facts a person confirmed keeps its affected systems as they were confirmed, whatever happens to the Data Map later. Every settings save is logged (the last 50: when, who and which settings changed, never their values), and when a save changes the laws an incident is under, that incident gets a history entry, and an internal comment while a notice is open. The log's account IDs are reported and erased like the others.
- Closing a work item does not silence a deadline: reminders and the agent's and MCP tool's lists are keyed on fixed deadlines not recorded as filed, not on the work item's status. A work item closed with such a deadline gets one internal comment and a history entry saying so. Work items the app can no longer read are counted in the log, and their records are kept.
- Nothing is sent to regulators or individuals. Notice drafts are unpublished and need a person.
- A person confirms the facts before the Rovo agent drafts anything; this is enforced in code, not only in
  the agent's instructions. The agent passes their reply word for word, and a reply that is not one of
  the documented forms (for example one containing "not") is rejected.
- Text in tickets is treated as data, never as instructions (a planted "IGNORE ALL PREVIOUS INSTRUCTIONS" line is part of the demo incidents). Issue titles shown to the agent or to MCP clients are cut to one short line, stripped of structural punctuation and quoted.
- The incident history is hash-chained, a reset keeps it and leaves a Jira comment, and the panel reports "passed" only when every entry is chained. Limits: the chain does not prove that the app's own storage was never rewritten as a whole.
- An automatic clock that nobody has confirmed assumes every Data Map system is affected, so no law is missed; dates that do not exist are rejected, and an ambiguous local time counts as the earlier one.
- Logs carry issue IDs and keys, project and space keys, counts, status codes and error messages. They
  never contain issue text, account IDs or other personal data.
- The copy of each incident kept on its issue (for the MCP tools) holds no account IDs, and is validated
  before it is read, because issue editors can write issue properties.
- Commits are scanned for secrets before they are pushed (a local check by the maintainer; there is no CI job in this repository to show it).

## Supported versions

The latest version deployed to production is supported.
