# Amanah Breach Clock

**Every breach and incident reporting deadline, the moment the incident starts.** A Forge app for Jira and Confluence, by Awani LLC.

When a Jira incident starts, Breach Clock works out which laws apply, why, and when each notice is due: privacy laws when personal data is involved, and the reporting duties your organisation is under (for example EU DORA, EU NIS2, SEC 8-K, HIPAA). It starts the clocks on the issue, reminds the team before each deadline and drafts the notices in Confluence for a person to review. It never sends anything.

*Engineering aid, not legal advice.*

## Install

- **Jira** is required. **Confluence** is optional (it adds notice drafts). If you use both, install in Jira first, then in Confluence.
- **Rovo** is optional (it adds the Breach Clock agent and the MCP tools).
- The app runs on Atlassian: it calls no outside services and stores its data only in your Atlassian site.

## Set up (site admin, 5 minutes)

Go to **Jira settings > Apps > Amanah Breach Clock** and fill in:

| Setting | What to enter |
|---|---|
| Markets (where your data subjects are) | The countries your customers or users are in |
| Controller established in | The country where your company is established |
| Time zone for deadlines (IANA) | For example `Asia/Riyadh` or `Europe/Berlin` |
| Contact point for notices | Name, role and email that notices should give |
| Confluence space key for notice drafts | The space where drafts are created (needed for "Draft notice") |
| Reporting duties (who your organisation is) | Tick the duties that apply to your organisation: EU DORA, EU NIS2, SEC 8-K Item 1.05, HIPAA (covered entity or business associate), India CERT-In, NYDFS 500.17 |
| Four-eyes rule (optional) | A second person must approve a notice draft before it can be marked filed |
| Incident label | The label that starts the clocks (default `privacy-incident`) |
| Fact tasks go to (privacy lead) | The person who gets the fact tasks |
| Data Map | The systems that hold personal data, with their cloud regions and data categories |

Click **Save settings**.

To try it without real data, use **Judge mode: try it in one minute**: choose a project and click **Create demo incidents**. You get six fictional incidents covering every clock state, one of them a DORA payment outage, and a fictional demo company.

## Use it on an incident

1. **Start the clock.** Add the incident label to a Jira issue. The clocks start at once, counted from when the issue was created (fail-safe).
2. **Confirm the details.** In the **Breach Clock** panel, click **Confirm details**, choose the affected systems and set the time you became aware. The deadlines are recalculated.
3. **Read the clocks.** One clock per law and audience (regulator, individuals), and one per stage for staged duties such as DORA's initial, intermediate and final reports, with the deadline in your time zone, its status, and the official quote of the rule with its link and check date. Laws not in scope are listed too. Under **Reporting duties**, a person records whether the incident is reportable and when that was decided; an undecided duty counts as reportable, so no deadline is missed.
4. **Get ready to file.** Under **Filing readiness**, see which facts each notice still needs and click **Ask for N missing fact(s)** to create a task for each. Answers are copied back when a task is done.
5. **Draft the notice.** Click **Draft notice** on a clock. An unpublished Confluence draft is created with the items still to complete marked. Saudi PDPL drafts are in Arabic and English.
6. **Record the filing.** After you file on the regulator's portal, click **Mark filed**. The margin before the deadline is recorded. The **History** shows every step with a tamper check, and you can search by the next deadline in JQL (`breachClockNextDue`).

Reminders are posted on the issue 24 hours and 6 hours before each deadline, and when it is overdue.

**Practice drill:** in the settings, under Judge mode, click **Start a practice drill**. You get one fictional incident whose clock starts now; its panel scores your response out of 100.

## Rovo agent

Pick the **Breach Clock** agent in Rovo chat and ask, for example, "Which breach clocks are due soonest?" or "Why does Saudi PDPL apply to this incident?".

The agent can also run the first steps of an incident response:

- assign an incident to the agent, or
- add **Trigger agent action** with the Breach Clock agent to a workflow transition (for example, to Notify).

It starts the clock, lists the laws and asks a person to confirm the facts. It drafts nothing before that confirmation, and it treats text in tickets as data, never as instructions.

## MCP tools

With Rovo MCP enabled for your organisation, coding agents can call seven tools: get the Data Map, check a data transfer, laws for a system or region, report a possible incident, get a breach clock, list open clocks, and open a privacy review. Instructions for coding agents: [breach-clock-skill](https://github.com/codewarriorGeek/breach-clock-skill).

## Laws covered

**Privacy laws** (apply by where the data and the people are): EU GDPR, UK GDPR, Saudi PDPL, UAE PDPL, India DPDP and California.

**Reporting duties** (apply by who your organisation is, ticked in the settings): EU DORA, EU NIS2, SEC Form 8-K Item 1.05, US HIPAA for covered entities and for business associates, India CERT-In and NYDFS 23 NYCRR 500.17.

Every deadline rule was checked word for word against the official text (privacy laws on 7 December 2026, reporting duties on 15 December 2026). The app shows the quote, the link and the check date on every clock.

**Not covered:** other US state breach laws, UK NIS, national variations of NIS2, telecom and payment-card rules. DORA's weekend and bank-holiday relief is not applied (the earlier date is shown), and SEC closures outside federal holidays are not counted. Confirm obligations with qualified counsel.

## Support

Email [privacy@fawzai.com](mailto:privacy@fawzai.com). Security reports: see the [security policy](/security/). Privacy: see the [privacy policy](/privacy/).
