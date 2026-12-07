/** Fetches recent FHIR Zulip messages and refreshes cached aggregates. */
export default async function(ctx:Context,_session:Session|null,opts:{
 /** Recent history window in days. @default 7 @minimum 1 @maximum 3650 */ days?:number;
}={}):Promise<{sync:any;topics:number;participants:number}>{const sync=await ctx.fns.fhir.sync({days:opts.days??7});const built=await ctx.fns.fhir.buildTopics({});return{sync,...built};}
