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
  read Confluence spaces, write Confluence pages, and personal data reporting (so closed accounts can
  be erased).
- Every change a person or the agent makes checks, as that person, that they may edit the issue.
- Nothing is sent to regulators or individuals. Notice drafts are unpublished and need a person.
- A person confirms the facts before the Rovo agent drafts anything; this is enforced in code, not only in
  the agent's instructions. The agent passes their reply word for word, and a reply that is not one of
  the documented forms (for example one containing "not") is rejected.
- Text in tickets is treated as data, never as instructions (a planted "IGNORE ALL PREVIOUS INSTRUCTIONS" line is part of the demo incidents).
- Logs carry issue IDs and keys, project and space keys, counts, status codes and error messages. They
  never contain issue text, account IDs or other personal data.
- The copy of each incident kept on its issue (for the MCP tools) holds no account IDs, and is validated
  before it is read, because issue editors can write issue properties.
- Commits are scanned for secrets before they are pushed.

## Supported versions

The latest version deployed to production is supported.
