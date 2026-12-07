/** Refreshes the public FHIR Zulip mirror every hour. */
export default {fn:"fhir.refresh",every:"1h",args:{days:7}};
