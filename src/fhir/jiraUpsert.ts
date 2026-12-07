/**
 * Writes parsed HL7 JIRA issues and their comments into `fhir.jira_issues` / `fhir.jira_comments`.
 *
 * An issue already stored is replaced only when the incoming `updated_at` is not older, so replaying an old bulk
 * file never overwrites newer live data. Comments are upserted by their JIRA id.
 * @param opts.issues Issues as returned by `fhir.jiraParse`.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Issues as returned by `fhir.jiraParse`. */
    issues: any[];
}): Promise<{ issues: number; comments: number }> {
    const cols = ["key", "jira_id", "project_key", "title", "description", "type", "priority", "status", "status_category",
        "resolution", "assignee", "reporter", "created_at", "updated_at", "resolved_at", "watches", "specification", "work_group",
        "change_category", "change_impact", "grouping", "related_artifacts", "related_pages", "related_sections", "related_url",
        "resolution_description", "raised_in_version", "applied_for_version", "selected_ballot", "vote", "vote_date",
        "duplicate_issue", "related_issues", "comment_count", "type_id", "status_id", "priority_id", "resolution_id",
        "duplicate_voted_issue", "block_vote", "request_in_person"];
    const clean = (v: any) => typeof v === "string" ? v.replace(/\u0000/g, "") : v;
    let issues = 0, comments = 0;
    for (const it of opts.issues ?? []) {
        const row = { ...it, comment_count: it.comments?.length ?? 0 };
        const updates = cols.filter((c) => c !== "key").map((c) => `${c}=EXCLUDED.${c}`).join(",");
        const done = await ctx.fns.procs.db.select({
            sql: `INSERT INTO fhir.jira_issues(${cols.join(",")},synced_at) VALUES(${cols.map(() => "?").join(",")},now())
                  ON CONFLICT(key) DO UPDATE SET ${updates},synced_at=now()
                  WHERE fhir.jira_issues.updated_at IS NULL OR EXCLUDED.updated_at IS NULL OR EXCLUDED.updated_at >= fhir.jira_issues.updated_at
                  RETURNING key`,
            params: cols.map((c) => clean(row[c] ?? null)),
        });
        if (!done.length) continue;
        issues++;
        await ctx.fns.procs.db.select({ sql: `DELETE FROM fhir.jira_issue_links WHERE issue_key=? RETURNING issue_key`, params: [it.key] });
        const links = ([["related", it.related_issues], ["duplicate", it.duplicate_issue], ["duplicate_voted", it.duplicate_voted_issue]] as const)
            .flatMap(([kind, v]) => [...new Set(String(v ?? "").match(/[A-Z][A-Z0-9]+-\d+/g) ?? [])].filter((k) => k !== it.key).map((k) => [kind, k]));
        for (const [kind, k] of links) await ctx.fns.procs.db.select({ sql: `INSERT INTO fhir.jira_issue_links(issue_key,related_key,kind) VALUES(?,?,?) ON CONFLICT DO NOTHING RETURNING issue_key`, params: [it.key, k, kind] });
        for (const c of it.comments ?? []) {
            await ctx.fns.procs.db.select({
                sql: `INSERT INTO fhir.jira_comments(id,issue_key,author,created_at,body) VALUES(?,?,?,?,?)
                      ON CONFLICT(id) DO UPDATE SET author=EXCLUDED.author,created_at=EXCLUDED.created_at,body=EXCLUDED.body RETURNING id`,
                params: [c.id, it.key, c.author, c.created_at, clean(c.body ?? "")],
            });
            comments++;
        }
    }
    return { issues, comments };
}
