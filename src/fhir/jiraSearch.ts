/**
 * Searches cached HL7 FHIR JIRA issues by text in their title, description, resolution and comments.
 *
 * PostgreSQL websearch syntax: bare words are ANDed, "quoted phrase" is exact, OR and -word work. A hit in the
 * title/description and hits in comments are combined per issue; `commentMatches` tells how many comments matched.
 * Ranking: an issue whose title holds every query term comes first (tuned against the old fhir-jira BM25 on
 * 10 queries: 37 of 50 top-5 hits have every term in the title, vs 27 before), then field weights
 * (title A > resolution B > description C), then comment hits as a small bonus.
 * Narrow with `specification`, `workGroup`, `status` (substring match) or `days` (updated within).
 * @param opts.query Search text in websearch syntax.
 * @param opts.specification Filter by specification, case-insensitive substring (e.g. "US Core").
 * @param opts.workGroup Filter by work group, case-insensitive substring.
 * @param opts.status Filter by status, case-insensitive substring (e.g. "Triaged", "Resolved").
 * @param opts.days Only issues updated within this many days.
 * @param opts.limit Maximum hits.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Search text in websearch syntax. */
    query: string;
    /** Filter by specification, case-insensitive substring (e.g. "US Core"). */
    specification?: string;
    /** Filter by work group, case-insensitive substring. */
    workGroup?: string;
    /** Filter by status, case-insensitive substring (e.g. "Triaged", "Resolved"). */
    status?: string;
    /** Only issues updated within this many days. @minimum 1 */
    days?: number;
    /** Maximum hits. @default 20 @minimum 1 @maximum 200 */
    limit?: number;
}): Promise<any[]> {
    // Paths and FHIRPath calls (Patient.name.hasValue()) are split the same way the index splits them.
    const q = String(opts.query ?? "").replace(/[.()\[\]]/g, " ").trim();
    if (!q) throw new Error("fhir.jiraSearch requires query");
    const limit = Math.max(1, Math.min(200, opts.limit ?? 20));
    const where: string[] = [], filters: any[] = [];
    if (opts.specification) { where.push(`i.specification ILIKE ?`); filters.push(`%${opts.specification}%`); }
    if (opts.workGroup) { where.push(`i.work_group ILIKE ?`); filters.push(`%${opts.workGroup}%`); }
    if (opts.status) { where.push(`i.status ILIKE ?`); filters.push(`%${opts.status}%`); }
    if (opts.days) { where.push(`i.updated_at > now() - make_interval(days => ?)`); filters.push(Number(opts.days)); }
    const rows = await ctx.fns.procs.db.select({
        sql: `WITH q AS (SELECT websearch_to_tsquery('english', ?) tq),
        ih AS (SELECT i.key, ts_rank('{0.02,0.05,0.2,1.0}', i.tsv, q.tq)
                             + CASE WHEN to_tsvector('english', i.key || ' ' || regexp_replace(i.title, '[.()\\[\\]]', ' ', 'g')) @@ q.tq THEN 1 ELSE 0 END r
               FROM fhir.jira_issues i, q WHERE i.tsv @@ q.tq),
        ch AS (SELECT c.issue_key key, count(*) n, max(ts_rank_cd(c.tsv, q.tq)) r FROM fhir.jira_comments c, q WHERE c.tsv @@ q.tq GROUP BY 1),
        hits AS (SELECT coalesce(ih.key, ch.key) key, coalesce(ih.r,0) + coalesce(ch.r,0)*0.1 + ln(1+coalesce(ch.n,0))*0.02 score,
                        coalesce(ch.n,0) comment_matches, ih.key IS NOT NULL in_issue
                 FROM ih FULL JOIN ch ON ch.key = ih.key)
        SELECT i.key, i.title, i.status, i.resolution, i.type, i.priority, i.specification, i.work_group,
               i.updated_at, i.comment_count, h.comment_matches, h.in_issue, round(h.score::numeric, 4) score,
               ts_headline('english', left(coalesce(nullif(i.description,''), i.title), 20000), websearch_to_tsquery('english', ?),
                 'MaxFragments=2,MaxWords=25,MinWords=8,StartSel=«,StopSel=»') excerpt
        FROM hits h JOIN fhir.jira_issues i ON i.key = h.key
        ${where.length ? "WHERE " + where.join(" AND ") : ""}
        ORDER BY h.score DESC, i.updated_at DESC LIMIT ?`,
        params: [q, q, ...filters, limit],
    });
    return rows.map((r: any) => ({
        key: r.key, title: r.title, status: r.status, resolution: r.resolution, type: r.type, priority: r.priority,
        specification: r.specification, workGroup: r.work_group, updatedAt: r.updated_at, comments: Number(r.comment_count),
        commentMatches: Number(r.comment_matches), matchedIn: r.in_issue ? (Number(r.comment_matches) ? "both" : "issue") : "comments",
        score: Number(r.score), excerpt: r.excerpt, url: `https://jira.hl7.org/browse/${r.key}`,
    }));
}
