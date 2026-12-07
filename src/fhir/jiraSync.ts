/**
 * Pulls recently updated issues of the HL7 "FHIR Specification Feedback" JIRA project into the local cache.
 *
 * Uses the public XML export of jira.hl7.org (no login; the site rejects requests without a browser User-Agent).
 * Starts from the newest cached `updated_at` minus one day (or `days` back when the cache is empty or `days` is
 * given) and walks forward one day at a time, paging 200 issues per request (a busy day — a bulk edit can touch
 * 500+ issues — would not fit one 1000-issue page in time). Runs hourly via `$cron_fhir-jira-sync`.
 * @param opts.days Look back this many days instead of resuming from the newest cached issue.
 * @param opts.maxRequests Stop after this many HTTP requests.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Look back this many days instead of resuming from the newest cached issue. @minimum 1 @maximum 4000 */
    days?: number;
    /** Stop after this many HTTP requests. @default 200 @minimum 1 @maximum 5000 */
    maxRequests?: number;
} = {}): Promise<{ from: string; issues: number; comments: number; requests: number; elapsed: number }> {
    await ctx.fns.procs.migrate.up({});
    const started = Date.now(), maxRequests = Math.max(1, Math.min(5000, opts.maxRequests ?? 200));
    // Days are walked in order, so the newest cached update is exactly how far the previous run got — even one
    // that was cut by maxRequests or died half-way.
    const last = (await ctx.fns.procs.db.select({ sql: `SELECT max(updated_at) m FROM fhir.jira_issues`, params: [] }))[0]?.m;
    const day = 86400000;
    const fromMs = opts.days ? Date.now() - opts.days * day : last ? new Date(last).getTime() - day : Date.now() - 30 * day;
    const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const run = (await ctx.fns.procs.db.select({ sql: `INSERT INTO fhir.jira_sync_runs(kind,detail) VALUES('sync',?) RETURNING id`, params: [JSON.stringify({ from: ymd(fromMs) })] }))[0].id;
    const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
    const base = "https://jira.hl7.org/sr/jira.issueviews:searchrequest-xml/temp/SearchRequest.xml";
    let issues = 0, comments = 0, requests = 0;
    const PAGE = 200;
    const get = async (jql: string, start: number) => {
        for (let attempt = 0; ; attempt++) {
            requests++;
            const url = `${base}?${new URLSearchParams({ jqlQuery: jql, tempMax: String(PAGE), "pager/start": String(start) })}`;
            let res: Response;
            try {
                res = await fetch(url, { headers: { "user-agent": UA, accept: "application/xml,text/xml,*/*" }, signal: AbortSignal.timeout(180000) });
            } catch (e) {
                if (attempt < 3) { await Bun.sleep(5000 * 2 ** attempt); continue; }
                throw new Error(`jira.hl7.org did not answer (${(e as Error).message}) for ${jql} from ${start}`);
            }
            if (res.ok) return await res.text();
            if ((res.status === 429 || res.status >= 500) && attempt < 4) { await Bun.sleep(2000 * 2 ** attempt); continue; }
            throw new Error(`jira.hl7.org HTTP ${res.status} for ${jql}`);
        }
    };
    try {
        for (let d = Date.parse(ymd(fromMs)); d <= Date.now() && requests < maxRequests; d += day) {
            const jql = `project = "FHIR Specification Feedback" and updated >= '${ymd(d)} 00:00' and updated <= '${ymd(d)} 23:59' order by updated asc`;
            for (let start = 0; requests < maxRequests; start += PAGE) {
                const xml = await get(jql, start);
                const { issues: parsed } = await ctx.fns.fhir.jiraParse({ xml });
                const r = await ctx.fns.fhir.jiraUpsert({ issues: parsed });
                issues += r.issues; comments += r.comments;
                const total = Number(xml.match(/<issue start="\d+" end="\d+" total="(\d+)"/)?.[1] ?? 0);
                if (!parsed.length || start + parsed.length >= (total || start + parsed.length + (parsed.length < PAGE ? 0 : 1))) break;
            }
            await Bun.sleep(300);
        }
        await ctx.fns.procs.db.select({ sql: `UPDATE fhir.jira_sync_runs SET finished_at=now(),ok=true,issues=?,comments=?,detail=detail||jsonb_build_object('requests',?::int) WHERE id=? RETURNING id`, params: [issues, comments, requests, run] });
    } catch (e) {
        await ctx.fns.procs.db.select({ sql: `UPDATE fhir.jira_sync_runs SET finished_at=now(),ok=false,issues=?,comments=?,detail=detail||jsonb_build_object('error',?::text) WHERE id=? RETURNING id`, params: [issues, comments, String(e), run] });
        throw e;
    }
    return { from: ymd(fromMs), issues, comments, requests, elapsed: (Date.now() - started) / 1000 };
}
