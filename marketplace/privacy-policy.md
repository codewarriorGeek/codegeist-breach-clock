# Amanah Breach Clock: privacy policy

Effective 11 December 2026, updated 19 December 2026. Provider: Awani LLC (Ohio, USA). Contact: privacy@fawzai.com.

Amanah Breach Clock ("the app") is a Forge app for Jira and Confluence Cloud. This policy explains what
data the app handles and where it stays.

## Summary

The app runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It calls no outside
services, and the developer receives none of your site's content.

## What the app reads

- Jira issues you mark as privacy incidents (summary, description, labels, dates), to decide which
  laws apply and when each notice is due.
- The settings your admin enters (markets served, the Data Map of systems and regions, time zone,
  the Confluence space for drafts, the fact owner, the reporting duties your organisation is under).
- Confluence space information, to create notice drafts in the space your admin chose.

## What the app stores, and where

All of it stays inside your Atlassian site:

- Incident records and settings in Forge storage for your site. A record holds the facts your team
  confirmed (affected systems, time of awareness, whether each reporting duty applies and when that
  was decided, the number of people affected if entered), links to the notice drafts and fact tasks, the
  answers your team gave in fact tasks (the text of the answering comment, up to 2,000 characters,
  which may contain personal data your team typed; restricted comments are never copied), and an
  audit history. The settings hold the contact point for notices (a name, role and email your admin
  enters). Records and settings contain the Atlassian account IDs of the people who started,
  confirmed, drafted, approved, filed or answered, of fact task assignees and of the privacy lead. No names,
  emails or other profile data from Atlassian accounts are stored. Once a week the app reports these
  account IDs to Atlassian's personal data reporting API and removes the IDs of closed accounts,
  leaving a note in the history.
- A copy of each incident record as an issue property on its own issue (without account IDs, and
  with answers shortened to 400 characters), and a copy of the settings as an app property, so the
  app's tools give the same answer in Jira and Confluence.
- Comments, fact tasks and work items it creates in Jira, and unpublished notice drafts it creates
  in Confluence. These are ordinary Jira and Confluence content that your team controls.

The app does not use cookies, analytics or tracking, and sends nothing to regulators or to individuals.

## Logs

Forge keeps the app's operational logs, which the developer can see for troubleshooting. The app
writes only issue IDs and keys, project and space keys, counts, status codes and error messages to
them. It never logs issue text, account IDs or other personal data.

The website breachclock.fawzai.com keeps standard web server logs (IP address, time, page) for
security, for up to 14 days. Its pages load fonts from Google Fonts.

## AI

The Rovo agent and MCP tools are provided through Atlassian Rovo, under your agreement with
Atlassian. Every legal decision (laws in scope, deadlines) is made by the app's deterministic engine,
not by an AI model. The app uses no other AI service. If your organisation connects the MCP tools to an
outside AI agent or client, the tool results (the Data Map, clock details, transfer checks) go to that
client under your control and your agreement with its provider.

## Data residency

The app stores data only in Atlassian Forge hosted storage and in your Jira and Confluence site, so it
is held in the same location as your Atlassian apps and moves with them when an admin changes the
location. In scope: incident records, settings, fact answers and account IDs. Out of scope: the app's
operational logs (kept by Atlassian, no issue content) and the processing of Rovo chat messages, which
Atlassian governs.

## Retention

Records are kept until the issue is deleted, a user resets the clock in the panel, or the app is
uninstalled.

## Uninstalling

Atlassian deletes the app's Forge storage for your site under its hosted storage data lifecycle: it is
soft deleted at uninstall and destroyed after Atlassian's retention period. The issue property copies
(which hold no account IDs), comments, fact tasks, work items and Confluence drafts the app created
are ordinary content in your site and stay until your team deletes them.

## Your rights and contact

The developer holds no personal data from your site, so requests about that data go to your own
Atlassian site admin. Questions about this policy: privacy@fawzai.com.

Changes to this policy are published at this address with a new effective date.
