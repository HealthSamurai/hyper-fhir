const sql=`ALTER TABLE fhir.zulip_topics ADD COLUMN IF NOT EXISTS embedding halfvec(3072);`;
export default{up:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql})},down:async(ctx:Context)=>{await ctx.fns.procs.db.exec({sql:"ALTER TABLE fhir.zulip_topics DROP COLUMN IF EXISTS embedding"})}};
