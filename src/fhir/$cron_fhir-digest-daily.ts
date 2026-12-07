/** Publishes daily hot FHIR discussions using a seven-day activity window. */
export default {fn:"fhir.digest",every:"1d",args:{period:"day",days:7,limit:10}};
