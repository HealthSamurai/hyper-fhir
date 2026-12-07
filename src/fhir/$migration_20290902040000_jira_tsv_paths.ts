// FHIRPath and element paths (`Patient.name.hasValue()`, `Observation.value[x]`) are one token to the english text
// parser, so a search for `hasValue` missed a third of the issues that use it. Dots, brackets and parentheses are
// turned into spaces before indexing; fhir.jiraSearch does the same to the query.
const norm = (col: string) => `regexp_replace(${col}, '[.()\\[\\]]', ' ', 'g')`;
const sql = `
ALTER TABLE fhir.jira_issues DROP COLUMN IF EXISTS tsv;
ALTER TABLE fhir.jira_issues ADD COLUMN tsv tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', key || ' ' || ${norm("coalesce(title,'')")}),'A') ||
  setweight(to_tsvector('english', ${norm("coalesce(resolution_description,'') || ' ' || coalesce(related_artifacts,'') || ' ' || coalesce(related_pages,'')")}),'B') ||
  setweight(to_tsvector('english', ${norm("left(coalesce(description,''),200000)")}),'C')
) STORED;
CREATE INDEX IF NOT EXISTS fhir_jira_issues_tsv_idx ON fhir.jira_issues USING gin(tsv);
ALTER TABLE fhir.jira_comments DROP COLUMN IF EXISTS tsv;
ALTER TABLE fhir.jira_comments ADD COLUMN tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', ${norm("left(body,200000)")})) STORED;
CREATE INDEX IF NOT EXISTS fhir_jira_comments_tsv_idx ON fhir.jira_comments USING gin(tsv);
`;
export default { up: async (ctx: Context) => { await ctx.fns.procs.db.exec({ sql }) } };
