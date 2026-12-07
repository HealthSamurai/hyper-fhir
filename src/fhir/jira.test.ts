import { test, expect } from "bun:test";
import jiraParse from "./jiraParse";
import jiraUpsert from "./jiraUpsert";

const xml = await Bun.file(new URL("./fixtures/jira-one-issue.xml", import.meta.url)).text();

test("jiraParse reads one public JIRA export item with fields, ballot custom fields and comments", async () => {
    const { issues } = await jiraParse({} as any, null, { xml });
    expect(issues.length).toBe(1);
    const i = issues[0];
    expect(i.key).toMatch(/^FHIR-\d+$/);
    expect(i.jira_id).toBeGreaterThan(0);
    expect(i.project_key).toBe("FHIR");
    expect(i.title.length).toBeGreaterThan(5);
    expect(i.title).not.toMatch(/^\[FHIR-/);
    expect(i.description).not.toMatch(/<p>|&lt;/);
    expect(i.status).toBeTruthy();
    expect(typeof i.status_id).toBe("number");
    expect(i.specification).toBeTruthy();
    expect(i.work_group).toBeTruthy();
    expect(i.updated_at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(i.comments.length).toBeGreaterThan(0);
    expect(i.comments[0].id).toBeGreaterThan(0);
    expect(i.comments[0].body).not.toMatch(/<a |<p>/);
});

test("jiraParse turns an export with no items into an empty list", async () => {
    const { issues } = await jiraParse({} as any, null, { xml: `<rss><channel><title>x</title></channel></rss>` });
    expect(issues).toEqual([]);
});

test("jiraUpsert keeps the newer copy, records links and comments", async () => {
    const calls: { sql: string; params: any[] }[] = [];
    const ctx: any = { fns: { procs: { db: { select: async (o: any) => { calls.push(o); return /INSERT INTO fhir\.jira_issues/.test(o.sql) ? [{ key: "FHIR-1" }] : [{}]; } } } } };
    const issue = { key: "FHIR-1", title: "t", description: "d", updated_at: "2026-01-01T00:00:00.000Z", related_issues: "FHIR-2, FHIR-3", duplicate_issue: "FHIR-1", comments: [{ id: 10, author: "a", created_at: null, body: "b" }] };
    const r = await jiraUpsert(ctx, null, { issues: [issue] });
    expect(r).toEqual({ issues: 1, comments: 1 });
    const upsert = calls.find((c) => /INSERT INTO fhir\.jira_issues/.test(c.sql))!;
    expect(upsert.sql).toMatch(/EXCLUDED\.updated_at >= fhir\.jira_issues\.updated_at/);
    const links = calls.filter((c) => /jira_issue_links\(issue_key/.test(c.sql)).map((c) => c.params.slice(1));
    expect(links).toEqual([["FHIR-2", "related"], ["FHIR-3", "related"]]);
});

test("jiraUpsert skips links and comments when an older copy loses to the stored one", async () => {
    const calls: string[] = [];
    const ctx: any = { fns: { procs: { db: { select: async (o: any) => { calls.push(o.sql); return []; } } } } };
    const r = await jiraUpsert(ctx, null, { issues: [{ key: "FHIR-1", related_issues: "FHIR-2", comments: [{ id: 1, body: "x" }] }] });
    expect(r).toEqual({ issues: 0, comments: 0 });
    expect(calls.length).toBe(1);
});
