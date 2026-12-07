const sql=`
ALTER TABLE fhir.jira_issues
 ADD COLUMN IF NOT EXISTS type_id integer,
 ADD COLUMN IF NOT EXISTS status_id integer,
 ADD COLUMN IF NOT EXISTS priority_id integer,
 ADD COLUMN IF NOT EXISTS resolution_id integer,
 ADD COLUMN IF NOT EXISTS duplicate_voted_issue text,
 ADD COLUMN IF NOT EXISTS block_vote text,
 ADD COLUMN IF NOT EXISTS request_in_person text,
 ADD COLUMN IF NOT EXISTS ai_issue_summary text,
 ADD COLUMN IF NOT EXISTS ai_comment_summary text,
 ADD COLUMN IF NOT EXISTS ai_resolution_summary text,
 ADD COLUMN IF NOT EXISTS embedding halfvec(3072),
 ADD COLUMN IF NOT EXISTS embed_hash text;
CREATE TABLE IF NOT EXISTS fhir.jira_issue_links(
 issue_key text NOT NULL REFERENCES fhir.jira_issues(key) ON DELETE CASCADE,
 related_key text NOT NULL,
 kind text NOT NULL,
 PRIMARY KEY(issue_key, related_key, kind)
);
CREATE INDEX IF NOT EXISTS fhir_jira_issue_links_related_idx ON fhir.jira_issue_links(related_key);
CREATE TABLE IF NOT EXISTS fhir.jira_chat_links(
 issue_key text NOT NULL,
 message_id bigint NOT NULL REFERENCES fhir.zulip_messages(zulip_id) ON DELETE CASCADE,
 topic_id integer NOT NULL REFERENCES fhir.zulip_topics(id) ON DELETE CASCADE,
 found_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(issue_key, message_id)
);
CREATE INDEX IF NOT EXISTS fhir_jira_chat_links_topic_idx ON fhir.jira_chat_links(topic_id);
CREATE INDEX IF NOT EXISTS fhir_jira_chat_links_message_idx ON fhir.jira_chat_links(message_id);
`;
export default{up:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql})},down:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql:`DROP TABLE IF EXISTS fhir.jira_chat_links; DROP TABLE IF EXISTS fhir.jira_issue_links; ALTER TABLE fhir.jira_issues DROP COLUMN IF EXISTS type_id, DROP COLUMN IF EXISTS status_id, DROP COLUMN IF EXISTS priority_id, DROP COLUMN IF EXISTS resolution_id, DROP COLUMN IF EXISTS duplicate_voted_issue, DROP COLUMN IF EXISTS block_vote, DROP COLUMN IF EXISTS request_in_person, DROP COLUMN IF EXISTS ai_issue_summary, DROP COLUMN IF EXISTS ai_comment_summary, DROP COLUMN IF EXISTS ai_resolution_summary, DROP COLUMN IF EXISTS embedding, DROP COLUMN IF EXISTS embed_hash;`})}};
