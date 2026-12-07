/** Builds a deep link to one public chat.fhir.org topic. */
export default function(_ctx:Context,_session:Session|null,opts:{
 /** Zulip stream name. */ stream:string;
 /** Zulip topic name. */ topic:string;
}):string{const encode=(s:string)=>encodeURIComponent(s).replace(/\./g,"%2E").replace(/\+/g,"%2B");return `https://chat.fhir.org/#narrow/stream/${encodeURIComponent(opts.stream).replace(/%20/g,".20")}/topic/${encode(opts.topic)}`;}
