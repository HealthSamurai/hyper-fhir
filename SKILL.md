---
name: fhir
description: "FHIR community mirror — chat.fhir.org (Zulip) streams, topics and messages plus HL7 FHIR JIRA issues and comments; search, hot discussions, issue details and News digests."
---
# FHIR community mirror

The plugin owns Postgres schema `fhir`. It holds two public sources:

- **Zulip** — the web-readable history of `chat.fhir.org`: streams, topics, messages, participants.
- **JIRA** — the HL7 "FHIR Specification Feedback" project (`FHIR-*` issues) from `jira.hl7.org`: issues with
  all ballot fields (specification, work group, resolution, vote, related artifacts) and their comments.

This plugin can serve as the **loader** behind a shared read-only service (such as the `fhirchat` plugin's
backend): its hourly crons fill schema `fhir`, and a separate job copies it to the database the service reads.

## Zulip

```ts
await ctx.fns.fhir.stats({});
await ctx.fns.fhir.refresh({ days: 7 });
await ctx.fns.fhir.hot({ days: 7, minMessages: 8, minParticipants: 3 });
await ctx.fns.fhir.thread({ topicId: 123 });
await ctx.fns.fhir.digest({ period: "day" });
```

`fhir-refresh` runs hourly. Daily and weekly News digest schedules publish the most active substantial discussions
through `news.put` and `news.summarize`.

## JIRA

```ts
await ctx.fns.fhir.jiraSearch({ query: "additional bindings" });               // issues + comments, ranked
await ctx.fns.fhir.jiraSearch({ query: "must support", specification: "US Core", status: "Triaged" });
await ctx.fns.fhir.jiraIssue({ key: "FHIR-48479" });                          // fields, comments, linked + similar issues, chat topics
await ctx.fns.fhir.jiraList({ workGroup: "Terminology", days: 30 });           // filter, newest first
await ctx.fns.fhir.jiraList({ groupBy: "work_group" });                       // counts per work group
await ctx.fns.fhir.jiraRefresh({});                                           // what the hourly cron runs: jiraSync + jiraLinks
await ctx.fns.fhir.jiraSync({});                                              // pull changes since the newest cached issue
await ctx.fns.fhir.jiraLinks({});                                             // link FHIR-12345 mentions in chat messages
await ctx.fns.fhir.jiraImport({ dir: "/path/to/bulk" });                      // seed from a directory of XML exports
```

Tables: `fhir.jira_issues` (key, title, description, status, resolution, specification, work_group,
resolution_description, related_*, vote, …, `tsv`), `fhir.jira_comments` (id, issue_key, author, created_at, body,
`tsv`), `fhir.jira_issue_links` (related / duplicate keys parsed from the issue fields), `fhir.jira_chat_links`
(issue key ↔ chat message and topic), `fhir.jira_sync_runs` (one row per import/sync with counts and error).

**Where the data comes from.** jira.hl7.org serves an anonymous XML export of a JQL search:
`/sr/jira.issueviews:searchrequest-xml/temp/SearchRequest.xml?jqlQuery=…&tempMax=1000&pager/start=N`. No login
is needed for this public project, but the site answers **403 to requests without a browser User-Agent**.
`fhir.jiraSync` asks one day at a time (`updated` within that day, ordered by update), paging by 1000, resumes from
the newest cached `updated_at` minus a day, and never lets an older copy overwrite a newer one. This is the same
export Gino Canessa's [JiraFhirUtils](https://github.com/GinoCanessa/JiraFhirUtils) uses (`download` command; it
sends a login cookie). History before the first sync is seeded with `fhir.jiraImport` from his `bulk.tar.gz`
archive (weekly/daily `*.xml` files, 2015 → Sep 2025).

`fhir-jira-sync` runs `fhir.jiraRefresh` hourly. Search uses PostgreSQL websearch syntax (`"quoted phrase"`, `OR`,
`-word`); an issue whose title holds every term ranks first, then field weights (title, then resolution and related
artifacts, then description), with comment hits as a small bonus. A busy JIRA day (a bulk edit can touch 500+
issues) is fetched in pages of 200; a run cut by `maxRequests` or an error resumes from the newest cached update.
