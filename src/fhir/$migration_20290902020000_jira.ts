const sql=`
CREATE SCHEMA IF NOT EXISTS fhir;
CREATE TABLE IF NOT EXISTS fhir.jira_issues(
 key text PRIMARY KEY,
 jira_id bigint UNIQUE,
 project_key text,
 title text NOT NULL DEFAULT '',
 description text NOT NULL DEFAULT '',
 type text, priority text, status text, status_category text, resolution text,
 assignee text, reporter text,
 created_at timestamptz, updated_at timestamptz, resolved_at timestamptz,
 watches integer DEFAULT 0,
 specification text, work_group text, change_category text, change_impact text, grouping text,
 related_artifacts text, related_pages text, related_sections text, related_url text,
 resolution_description text, raised_in_version text, applied_for_version text, selected_ballot text,
 vote text, vote_date text, duplicate_issue text, related_issues text,
 comment_count integer NOT NULL DEFAULT 0,
 synced_at timestamptz NOT NULL DEFAULT now(),
 tsv tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('english', key || ' ' || coalesce(title,'')),'A') ||
  setweight(to_tsvector('english', coalesce(resolution_description,'') || ' ' || coalesce(related_artifacts,'') || ' ' || coalesce(related_pages,'')),'B') ||
  setweight(to_tsvector('english', left(coalesce(description,''),200000)),'C')
 ) STORED
);
CREATE TABLE IF NOT EXISTS fhir.jira_comments(
 id bigint PRIMARY KEY,
 issue_key text NOT NULL REFERENCES fhir.jira_issues(key) ON DELETE CASCADE,
 author text, created_at timestamptz, body text NOT NULL DEFAULT '',
 tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', left(body,200000))) STORED
);
CREATE INDEX IF NOT EXISTS fhir_jira_issues_tsv_idx ON fhir.jira_issues USING gin(tsv);
CREATE INDEX IF NOT EXISTS fhir_jira_issues_updated_idx ON fhir.jira_issues(updated_at DESC);
CREATE INDEX IF NOT EXISTS fhir_jira_issues_spec_idx ON fhir.jira_issues(specification);
CREATE INDEX IF NOT EXISTS fhir_jira_issues_wg_idx ON fhir.jira_issues(work_group);
CREATE INDEX IF NOT EXISTS fhir_jira_issues_status_idx ON fhir.jira_issues(status);
CREATE INDEX IF NOT EXISTS fhir_jira_comments_issue_idx ON fhir.jira_comments(issue_key, created_at);
CREATE INDEX IF NOT EXISTS fhir_jira_comments_tsv_idx ON fhir.jira_comments USING gin(tsv);
CREATE TABLE IF NOT EXISTS fhir.jira_sync_runs(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 ok boolean, issues integer DEFAULT 0, comments integer DEFAULT 0, detail jsonb
);
`;
export default{up:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql})},down:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql:"DROP TABLE IF EXISTS fhir.jira_sync_runs; DROP TABLE IF EXISTS fhir.jira_comments; DROP TABLE IF EXISTS fhir.jira_issues;"})}};
