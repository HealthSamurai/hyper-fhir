/**
 * Finds HL7 JIRA issue keys (FHIR-12345 or jira.hl7.org/browse/FHIR-12345) in cached chat.fhir.org messages and
 * records them in `fhir.jira_chat_links`, so an issue shows its chat discussions and a topic its issues.
 *
 * Incremental: by default only messages newer than the newest linked one are scanned; `full` rescans everything.
 * A key is linked even when the issue is not cached yet, so links appear as soon as the issue arrives.
 * @param opts.full Rescan all messages instead of only new ones.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Rescan all messages instead of only new ones. @default false */
    full?: boolean;
} = {}): Promise<{ scanned: number; links: number; issues: number; topics: number; elapsed: number }> {
    await ctx.fns.procs.migrate.up({});
    const started = Date.now();
    const from = opts.full ? 0 : Number((await ctx.fns.procs.db.select({ sql: `SELECT coalesce(max(message_id),0)::text m FROM fhir.jira_chat_links`, params: [] }))[0]?.m ?? 0);
    const rows = await ctx.fns.procs.db.select({
        sql: `WITH m AS (
                SELECT zulip_id, topic_id, content || ' ' || content_text AS body FROM fhir.zulip_messages
                WHERE zulip_id > ? AND (content_text ~ 'FHIR-[0-9]{3,6}' OR content ~ 'FHIR-[0-9]{3,6}')),
              k AS (SELECT DISTINCT m.zulip_id, m.topic_id, upper(x[1]) AS issue_key
                    FROM m, regexp_matches(m.body, '\\m(FHIR-[0-9]{3,6})\\M', 'gi') AS x),
              ins AS (INSERT INTO fhir.jira_chat_links(issue_key, message_id, topic_id)
                      SELECT issue_key, zulip_id, topic_id FROM k ON CONFLICT DO NOTHING RETURNING issue_key, topic_id)
              SELECT (SELECT count(*) FROM m)::int scanned, count(*)::int links,
                     count(DISTINCT issue_key)::int issues, count(DISTINCT topic_id)::int topics FROM ins`,
        params: [from],
    });
    const r = rows[0] ?? {};
    return { scanned: Number(r.scanned ?? 0), links: Number(r.links ?? 0), issues: Number(r.issues ?? 0), topics: Number(r.topics ?? 0), elapsed: (Date.now() - started) / 1000 };
}
