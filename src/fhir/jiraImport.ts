/**
 * Loads a directory of HL7 JIRA XML exports (the JiraFhirUtils bulk archive layout) into the FHIR JIRA cache.
 *
 * Use once to seed history; `fhir.jiraSync` keeps it fresh afterwards. Files are processed in name order and
 * newer data always wins, so the import can be re-run safely.
 * @param opts.dir Directory holding the `*.xml` export files.
 * @param opts.limit Process at most this many files (for a trial run).
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Directory holding the `*.xml` export files. */
    dir: string;
    /** Process at most this many files (for a trial run). @minimum 1 */
    limit?: number;
}): Promise<{ files: number; issues: number; comments: number; elapsed: number }> {
    await ctx.fns.procs.migrate.up({});
    const started = Date.now();
    const files = [...new Bun.Glob("*.xml").scanSync({ cwd: opts.dir })].sort().slice(0, opts.limit ?? Infinity);
    const run = (await ctx.fns.procs.db.select({ sql: `INSERT INTO fhir.jira_sync_runs(kind,detail) VALUES('import',?) RETURNING id`, params: [JSON.stringify({ dir: opts.dir, files: files.length })] }))[0].id;
    let issues = 0, comments = 0;
    try {
        for (const f of files) {
            const { issues: parsed } = await ctx.fns.fhir.jiraParse({ xml: await Bun.file(`${opts.dir}/${f}`).text() });
            const r = await ctx.fns.fhir.jiraUpsert({ issues: parsed });
            issues += r.issues; comments += r.comments;
        }
        await ctx.fns.procs.db.exec({ sql: `UPDATE fhir.jira_sync_runs SET finished_at=now(),ok=true,issues=${issues},comments=${comments} WHERE id=${Number(run)}` });
    } catch (e) {
        await ctx.fns.procs.db.select({ sql: `UPDATE fhir.jira_sync_runs SET finished_at=now(),ok=false,issues=?,comments=?,detail=detail||jsonb_build_object('error',?::text) WHERE id=? RETURNING id`, params: [issues, comments, String(e), run] });
        throw e;
    }
    return { files: files.length, issues, comments, elapsed: (Date.now() - started) / 1000 };
}
