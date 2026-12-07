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

### What is in it

The HL7 JIRA project **"FHIR Specification Feedback"** (keys `FHIR-*`): every change request, technical
correction, question and comment raised against the FHIR core specification and against ~210 implementation guides
and related specs, from 2014 to today (≈45 000 issues, ≈75 000 comments), refreshed hourly. Each issue is a decision
record: what was asked, how the HL7 work group resolved it, the vote, and in which version it was applied.

| field | what it tells you |
|---|---|
| `specification` | the spec the issue is raised against, with a " (FHIR)" suffix: `FHIR Core (FHIR)` ≈15k, `US Core (FHIR)` ≈2k, `FHIRPath (FHIR)` ≈480, `AU Core (FHIR)`, `US QI Core (FHIR)`, … |
| `work_group` | the HL7 work group that owns it: `FHIR Infrastructure`, `Terminology Infrastructure`, `Orders & Observations`, … (44 in all) |
| `type` | `Change Request` (≈80%), `Technical Correction`, `Question`, `Comment` |
| `status` | Submitted → Triaged → Waiting for Input → Resolved - change required / Resolved - No Change → Applied → Published; also Duplicate, Deferred |
| `resolution` | Persuasive, Persuasive with Modification, Not Persuasive, Not Persuasive with Modification, Considered - Question answered / No action required, Retracted, Duplicate, Unresolved |
| `resolution_description` | **the decision text** — read this first |
| `vote`, `vote_date` | e.g. `Grahame Grieve/Corey Spears: 11-0-0` (mover/seconder: for-against-abstain) |
| `related_artifacts`, `related_pages`, `related_sections`, `related_url` | which resource, page or section of the spec it is about |
| `raised_in_version`, `applied_for_version` | spec version the issue was raised against / fixed in |
| `related_issues`, `duplicate_issue` | parsed into `fhir.jira_issue_links` |
| comments | the discussion inside JIRA, oldest first |
| chat topics | chat.fhir.org topics whose messages mention the key (`fhir.jira_chat_links`) |

### How to search

```ts
await ctx.fns.fhir.jiraSearch({ query: "fhirpath hasValue" });                      // ranked issues
await ctx.fns.fhir.jiraSearch({ query: "hasValue", specification: "FHIRPath" });     // only the FHIRPath spec
await ctx.fns.fhir.jiraSearch({ query: "must support", specification: "US Core", status: "Triaged" });
await ctx.fns.fhir.jiraIssue({ key: "FHIR-53811" });          // decision, vote, comments, linked + similar, chat topics
await ctx.fns.fhir.jiraList({ workGroup: "Terminology", days: 30 });                  // recent, newest first
await ctx.fns.fhir.jiraList({ specification: "US Core", groupBy: "status" });         // counts per status
```

- **Query syntax** is PostgreSQL websearch: bare words are ANDed, `"quoted phrase"` is exact, `OR`, `-word`.
  English stemming applies (`bindings` finds `binding`). FHIRPath calls and element paths are split at `.`, `()`
  and `[]` on both sides, so `Patient.name.hasValue()`, `hasValue()` and `hasValue` all match the same issues. Version
  numbers split the same way (`R4.0.1` → `R4 0 1`), which only widens a match.
- **Ranking**: issues whose title (with the key) holds every term come first; then title > resolution and related
  artifacts > description; matching comments add a small bonus. `matchedIn` says `issue`, `comments` or `both`.
- **Narrow, do not lengthen the query.** A spec name in the query (`fhirpath hasValue`) must also appear in the issue
  text; prefer `specification: "FHIRPath"`. Filters are case-insensitive substrings: `specification`,
  `workGroup`, `status`, `days` (updated within). `jiraList` adds `resolution`, `type`, `reporter`, `groupBy`.
- **The same topic sits under several specs.** FHIRPath behaviour is decided in both `FHIRPath (FHIR)` (the language)
  and `FHIR Core (FHIR)` (FHIR-specific functions such as `hasValue()` and `getValue()`), and IGs raise their own
  issues (`eu-lab-1 … should be changed to hasValue()`). Search without a spec filter first, then narrow.
- **Read the decision, not just the title.** Status `Duplicate` points elsewhere (`linked`), `Resolved - No Change`
  with `Not Persuasive` means rejected, `Applied`/`Published` means it is in the spec. A long-standing question
  usually has several issues over the years — read them newest first.
- **Then the chat.** `jiraIssue(...).discussions` lists chat.fhir.org topics that mention the key, people first,
  github/CI bot channels last; read one with `fhir.thread({ topicId })`. In the other direction, find the posts
  that cite an issue by searching the chat for its key.
- **For counts and anything else** use SQL over `fhir.jira_issues` / `fhir.jira_comments` (`tsv` columns hold the
  search vectors): e.g. issues per work group per year, open issues on a resource.

Example — "how does FHIRPath `hasValue()` behave?": `jiraSearch({ query: "hasValue" })` gives FHIR-12290 (defined
for primitives, Published), FHIR-41458 and FHIR-53811 (return value clarified, Applied), FHIR-44742 (extending it to
System primitives — Not Persuasive), FHIR-51612 (Duplicate) and FHIR-57057 (an IG moving its invariants to
`hasValue()`). `Patient.name.hasValue()` as a query matches only issues that mention all three words — FHIR-53948. `jiraIssue({ key: "FHIR-53811" })` has the decision
text, the vote (11-0-0) and the chat topic `#fhirpath > hasValue`.

### Loading and freshness

```ts
await ctx.fns.fhir.jiraRefresh({});                     // what the hourly cron runs: jiraSync + jiraLinks
await ctx.fns.fhir.jiraSync({ days: 3 });               // pull changes of the last days (default: resume)
await ctx.fns.fhir.jiraLinks({ full: true });           // rebuild FHIR-12345 mentions from chat messages
await ctx.fns.fhir.jiraImport({ dir: "/path/to/bulk" }); // seed history from a directory of XML exports
```

Tables: `fhir.jira_issues`, `fhir.jira_comments`, `fhir.jira_issue_links`, `fhir.jira_chat_links`,
`fhir.jira_sync_runs` (one row per import/sync with counts and the error, if any).

**Where the data comes from.** jira.hl7.org serves an anonymous XML export of a JQL search:
`/sr/jira.issueviews:searchrequest-xml/temp/SearchRequest.xml?jqlQuery=…&tempMax=200&pager/start=N`. No login is
needed for this public project, but the site answers **403 to requests without a browser User-Agent**.
`fhir.jiraSync` asks one day at a time (`updated` within that day), pages by 200 (a bulk edit can touch 500+ issues
in a day), retries on timeouts, resumes from the newest cached update, and never lets an older copy overwrite a
newer one. This is the export Gino Canessa's [JiraFhirUtils](https://github.com/GinoCanessa/JiraFhirUtils) uses
(`download`, with a login cookie); history before the first sync is seeded with `fhir.jiraImport` from his
`bulk.tar.gz` (weekly/daily `*.xml`, 2015 → Sep 2025). `fhir-jira-sync` runs `fhir.jiraRefresh` hourly.
