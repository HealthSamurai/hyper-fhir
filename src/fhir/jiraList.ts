/**
 * Lists cached HL7 FHIR JIRA issues by field filters, newest update first, or counts them grouped by one field.
 *
 * Mirrors JiraFhirUtils `list_issues` / `list_work_groups`: filters are case-insensitive substrings. With
 * `groupBy` it returns `[{ value, count }]` instead of issues — e.g. groupBy "work_group" lists work groups.
 * @param opts.specification Specification substring.
 * @param opts.workGroup Work group substring.
 * @param opts.status Status substring.
 * @param opts.resolution Resolution substring.
 * @param opts.type Issue type substring.
 * @param opts.reporter Reporter username.
 * @param opts.days Only issues updated within this many days.
 * @param opts.groupBy Return counts grouped by this column instead of issues.
 * @param opts.limit Maximum rows.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Specification substring. */ specification?: string;
    /** Work group substring. */ workGroup?: string;
    /** Status substring. */ status?: string;
    /** Resolution substring. */ resolution?: string;
    /** Issue type substring. */ type?: string;
    /** Reporter username. */ reporter?: string;
    /** Only issues updated within this many days. @minimum 1 */ days?: number;
    /** Return counts grouped by this column instead of issues. */
    groupBy?: "specification" | "work_group" | "status" | "resolution" | "type" | "priority" | "reporter" | "assignee" | "applied_for_version" | "raised_in_version";
    /** Maximum rows. @default 50 @minimum 1 @maximum 1000 */ limit?: number;
} = {}): Promise<any[]> {
    const where: string[] = [], params: any[] = [];
    const like = (col: string, v?: string) => { if (v) { where.push(`${col} ILIKE ?`); params.push(`%${v}%`); } };
    like("specification", opts.specification); like("work_group", opts.workGroup); like("status", opts.status);
    like("resolution", opts.resolution); like("type", opts.type);
    if (opts.reporter) { where.push(`reporter = ?`); params.push(opts.reporter); }
    if (opts.days) { where.push(`updated_at > now() - make_interval(days => ?)`); params.push(Number(opts.days)); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.max(1, Math.min(1000, opts.limit ?? 50));
    if (opts.groupBy) {
        const cols = ["specification", "work_group", "status", "resolution", "type", "priority", "reporter", "assignee", "applied_for_version", "raised_in_version"];
        if (!cols.includes(opts.groupBy)) throw new Error(`fhir.jiraList: groupBy must be one of ${cols.join(", ")}`);
        return (await ctx.fns.procs.db.select({ sql: `SELECT ${opts.groupBy} AS value, count(*)::int AS count FROM fhir.jira_issues ${w} GROUP BY 1 ORDER BY 2 DESC LIMIT ?`, params: [...params, limit] }));
    }
    const rows = await ctx.fns.procs.db.select({
        sql: `SELECT key,title,status,resolution,type,priority,specification,work_group,reporter,updated_at,comment_count FROM fhir.jira_issues ${w} ORDER BY updated_at DESC NULLS LAST LIMIT ?`,
        params: [...params, limit],
    });
    return rows.map((r: any) => ({ ...r, url: `https://jira.hl7.org/browse/${r.key}` }));
}
