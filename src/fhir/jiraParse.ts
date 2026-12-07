/**
 * Parses one HL7 JIRA RSS/XML export (SearchRequest.xml) into issue records with their comments.
 *
 * Pure: no network, no database. Uses the built-in `Bun.XML` parser. Used by `fhir.jiraImport` (bulk files) and
 * `fhir.jiraSync` (live export). HTML in descriptions and comments is reduced to plain text; dates become ISO 8601.
 * Field mapping follows JiraFhirUtils `IssueRecord` (custom field ids of jira.hl7.org).
 * @param opts.xml Full XML text of one export.
 */
export default async function (_ctx: Context, _session: Session | null, opts: {
    /** Full XML text of one JIRA export. */
    xml: string;
}): Promise<{ issues: any[] }> {
    const CF: Record<string, string> = {
        customfield_11302: "specification", customfield_11400: "work_group", customfield_10512: "change_category",
        customfield_10511: "change_impact", customfield_11402: "grouping", customfield_11300: "related_artifacts",
        customfield_11301: "related_pages", customfield_10518: "related_sections", customfield_10612: "related_url",
        customfield_10618: "resolution_description", customfield_11808: "raised_in_version",
        customfield_11807: "applied_for_version", customfield_10902: "selected_ballot", customfield_10510: "vote",
        customfield_10525: "vote_date", customfield_14909: "duplicate_issue", customfield_14905: "related_issues",
        customfield_14907: "duplicate_voted_issue", customfield_14904: "block_vote", customfield_11000: "request_in_person",
    };
    const num = (n: any) => { const v = Number(n?.["@id"]); return Number.isFinite(v) ? v : null; };
    const arr = (v: any): any[] => v == null ? [] : Array.isArray(v) ? v : [v];
    const text = (n: any): string => {
        if (n == null) return "";
        if (typeof n === "string" || typeof n === "number") return String(n).trim();
        if (Array.isArray(n)) return n.map(text).join(" ").trim();
        if (n["#text"] != null) return text(n["#text"]);
        return "";
    };
    const strip = (h: string) => h
        .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/tr>|<\/h\d>/gi, "\n").replace(/<[^>]*>/g, "")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
        .replace(/[ \t\f\v\r]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();
    const iso = (s: string) => { if (!s) return null; const d = new Date(s); return isNaN(+d) ? null : d.toISOString(); };
    const cfValue = (cf: any): string | null => {
        const v = cf?.customfieldvalues; if (!v || typeof v !== "object") return null;
        const parts = arr(v.label ?? v.customfieldvalue).map((x: any) => strip(text(x))).filter(Boolean);
        return parts.join(", ") || null;
    };

    const channel = (Bun as any).XML.parse(opts.xml)?.rss?.channel;
    const issues: any[] = [];
    for (const it of arr(channel?.item)) {
        const key = text(it.key); if (!key) continue;
        const custom: Record<string, string | null> = {};
        for (const cf of arr(it.customfields?.customfield)) { const f = CF[cf["@id"]]; if (f) custom[f] = cfValue(cf); }
        const comments = arr(it.comments?.comment).map((c: any) => ({
            id: Number(c["@id"] ?? 0), author: c["@author"] ?? null, created_at: iso(c["@created"] ?? ""), body: strip(text(c)),
        })).filter((c: any) => c.id);
        const assignee = it.assignee?.["@username"];
        issues.push({
            key, jira_id: Number(it.key?.["@id"] ?? 0) || null, project_key: it.project?.["@key"] ?? null,
            title: strip(text(it.summary) || text(it.title).replace(/^\[[^\]]+\]\s*/, "")),
            description: strip(text(it.description)),
            type: text(it.type) || null, priority: text(it.priority) || null, status: text(it.status) || null,
            type_id: num(it.type), priority_id: num(it.priority), status_id: num(it.status), resolution_id: num(it.resolution) ?? -1,
            status_category: it.statusCategory?.["@key"] ?? null, resolution: text(it.resolution) || "Unresolved",
            assignee: !assignee || assignee === "-1" ? null : assignee, reporter: it.reporter?.["@username"] ?? null,
            created_at: iso(text(it.created)), updated_at: iso(text(it.updated)), resolved_at: iso(text(it.resolved)),
            watches: Number(text(it.watches) || 0) || 0,
            ...Object.fromEntries(Object.values(CF).map((f) => [f, custom[f] ?? null])),
            comments,
        });
    }
    return { issues };
}
