# Security policy

## Reporting a vulnerability

Email privacy@fawzai.com with the steps to reproduce. You will get a reply within 5 working days.
Please do not open a public issue for a security problem.

## How the app is built to limit risk

- Runs on Atlassian: Forge functions only, no remote hosts, no egress, no outside services.
- Least scopes: Forge storage, read and write Jira work, read Confluence spaces, write Confluence pages.
- Nothing is sent to regulators or individuals. Notice drafts are unpublished and need a person.
- A person confirms the facts before the Rovo agent drafts anything; the agent passes their reply word for word.
- Text in tickets is treated as data, never as instructions (a planted "IGNORE ALL PREVIOUS INSTRUCTIONS" line is part of the demo incidents).
- Logs carry issue IDs, counts and error messages only.
- Every commit is scanned for secrets before it is pushed.

## Supported versions

The latest version deployed to production is supported.
