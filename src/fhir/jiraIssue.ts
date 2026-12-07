/**
 * Reads one cached HL7 FHIR JIRA issue with all fields, its comments and related issues.
 *
 * Related issues follow the approach of JiraFhirUtils `find_related_issues`: explicit links (`related_issues`,
 * `duplicate_issue`) first, then issues with similar text (title words) in the same specification. `discussions`
 * lists chat.fhir.org topics that mention the issue (from `fhir.jiraLinks`).
 * @param opts.key Issue key, e.g. FHIR-48479.
 * @param opts.related Maximum similar issues to add. 0 disables.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Issue key, e.g. FHIR-48479. */
    key: string;
    /** Maximum similar issues to add; 0 disables. @default 5 @minimum 0 @maximum 50 */
    related?: number;
}): Promise<any> {
    const key = String(opts.key ?? "").trim().toUpperCase();
    const issue = (await ctx.fns.procs.db.select({ sql: `SELECT * FROM fhir.jira_issues WHERE key=?`, params: [key] }))[0];
    if (!issue) throw new Error(`fhir.jiraIssue: ${key} is not in the cache (fhir.jiraSync loads recent changes)`);
    delete issue.tsv;
    const comments = await ctx.fns.procs.db.select({ sql: `SELECT id,author,created_at,body FROM fhir.jira_comments WHERE issue_key=? ORDER BY created_at,id`, params: [key] });
    const linkedKeys = [...new Set(`${issue.related_issues ?? ""} ${issue.duplicate_issue ?? ""}`.match(/[A-Z][A-Z0-9]+-\d+/g) ?? [])].filter((k) => k !== key);
    const pick = `key,title,status,resolution,specification,updated_at`;
    const linked = linkedKeys.length ? await ctx.fns.procs.db.select({ sql: `SELECT ${pick} FROM fhir.jira_issues WHERE key = ANY(?::text[])`, params: [linkedKeys] }) : [];
    const n = Math.max(0, Math.min(50, opts.related ?? 5));
    const similar = n ? await ctx.fns.procs.db.select({
        sql: `WITH q AS (SELECT to_tsquery('english', string_agg(w, ' | ')) tq FROM (SELECT DISTINCT lexeme w FROM unnest(to_tsvector('english', ?)) LIMIT 12) x)
              SELECT ${pick}, round(ts_rank_cd(i.tsv, q.tq)::numeric,4) score FROM fhir.jira_issues i, q
              WHERE i.tsv @@ q.tq AND i.key <> ? AND NOT (i.key = ANY(?::text[])) AND (?::text IS NULL OR i.specification = ?)
              ORDER BY ts_rank_cd(i.tsv, q.tq) DESC LIMIT ?`,
        params: [String(issue.title ?? "").replace(/[.()\[\]]/g, " "), key, linkedKeys, issue.specification, issue.specification, n],
    }) : [];
    return { ...issue, url: `https://jira.hl7.org/browse/${key}`, comments, linked, similar, discussions: (await ctx.fns.procs.db.select({
        // A github/CI mirror channel (one author over 90% of its messages, like the fhircast-github bot) names the
        // issue in commit and PR titles; people talking about it matter more, so those channels go last.
        sql: `WITH topics AS (SELECT DISTINCT topic_id FROM fhir.jira_chat_links WHERE issue_key = ?),
              per AS (SELECT m.stream_id, m.sender_email, count(*) c FROM fhir.zulip_messages m
                      WHERE m.stream_id IN (SELECT t.stream_id FROM fhir.zulip_topics t WHERE t.id IN (SELECT topic_id FROM topics))
                      GROUP BY 1, 2),
              bots AS (SELECT stream_id FROM per GROUP BY stream_id HAVING max(c)::numeric / sum(c) > 0.9)
              SELECT t.id topic_id, s.name stream, t.topic, t.message_count, t.participant_count,
                     count(l.message_id)::int mentions, to_timestamp(max(m.timestamp)) last_mention_at,
                     (b.stream_id IS NOT NULL) machine_feed
              FROM fhir.jira_chat_links l JOIN fhir.zulip_topics t ON t.id = l.topic_id JOIN fhir.zulip_streams s ON s.id = t.stream_id
              JOIN fhir.zulip_messages m ON m.zulip_id = l.message_id LEFT JOIN bots b ON b.stream_id = t.stream_id
              WHERE l.issue_key = ? GROUP BY 1,2,3,4,5,b.stream_id
              ORDER BY (b.stream_id IS NOT NULL), t.participant_count DESC, max(m.timestamp) DESC LIMIT 20`,
        params: [key, key],
    })).map((d: any) => ({ ...d, url: `https://chat.fhir.org/#narrow/stream/${encodeURIComponent(d.stream).replace(/\./g, "%2E").replace(/%/g, ".")}/topic/${encodeURIComponent(d.topic).replace(/\./g, "%2E").replace(/%/g, ".")}` })) };
}
