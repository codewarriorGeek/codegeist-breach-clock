# Amanah Breach Clock: privacy policy

Effective 10 December 2026.

Amanah Breach Clock ("the app") is a Forge app for Jira and Confluence Cloud. This policy explains what
data the app handles and where it stays.

## Summary

The app runs entirely on Atlassian's Forge platform ("Runs on Atlassian"). It calls no outside
services, and the developer receives none of your site's content.

## What the app reads

- Jira issues you mark as privacy incidents (summary, description, labels, dates), to decide which
  privacy laws apply and when each notice is due.
- The settings your admin enters (markets served, the Data Map of systems and regions, time zone,
  the Confluence space for drafts, the fact owner).
- Confluence space information, to create notice drafts in the space your admin chose.

## What the app stores, and where

All of it stays inside your Atlassian site:

- Incident records and settings in Forge storage for your site. Each record keeps an audit history
  with the Atlassian account IDs of the people who started, confirmed, filed or answered (and the
  privacy lead chosen in the settings), so your team can see who did what. This is personal data,
  kept inside your site for as long as the incident record exists. Once a week the app asks Atlassian
  which of these accounts have been closed, using Atlassian's personal data reporting API, and
  removes the IDs of closed accounts from its records, leaving a note in the history.
- A copy of each incident record as an issue property on its own issue, and a copy of the settings
  as an app property, so the app's tools give the same answer in Jira and Confluence.
- Comments, fact tasks and work items it creates in Jira, and unpublished notice drafts it creates
  in Confluence. These are ordinary Jira and Confluence content that your team controls.

The app does not use cookies, analytics or tracking, and sends nothing to regulators or to individuals.

## Logs

Forge keeps the app's operational logs, which the developer can see for troubleshooting. The app
writes only issue IDs, counts and error messages to them, never issue text or personal data.

## AI

The Rovo agent and MCP tools are provided through Atlassian Rovo, under your agreement with
Atlassian. Every legal decision (laws in scope, deadlines) is made by the app's deterministic engine,
not by an AI model. The app uses no other AI service.

## Uninstalling

Forge storage for your site is removed under Atlassian's Forge platform rules when the app is
uninstalled. Comments, issue properties, work items and Confluence drafts the app created stay in
your site, like any other content, until your team deletes them.

## Your rights and contact

The developer holds no personal data from your site, so requests about that data go to your own
Atlassian site admin. Questions about this policy: privacy@fawzai.com.

Changes to this policy are published at this address with a new effective date.
