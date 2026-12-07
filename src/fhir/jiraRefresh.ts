/**
 * Hourly refresh of the HL7 FHIR JIRA cache: pulls recently updated issues, then links chat messages that mention
 * issue keys. Runs from `$cron_fhir-jira-sync`; safe to call by hand.
 * @param opts.maxRequests Upper bound of JIRA requests in this run.
 */
export default async function (ctx: Context, _session: Session | null, opts: {
    /** Upper bound of JIRA requests in this run. @default 50 @minimum 1 @maximum 5000 */
    maxRequests?: number;
} = {}): Promise<{ sync: any; links: any }> {
    const sync = await ctx.fns.fhir.jiraSync({ maxRequests: opts.maxRequests ?? 50 });
    const links = await ctx.fns.fhir.jiraLinks({});
    return { sync, links };
}
