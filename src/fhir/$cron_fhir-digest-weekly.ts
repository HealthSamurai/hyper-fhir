/** Publishes a weekly best-of recap of hot FHIR discussions. */
export default {fn:"fhir.digest",every:"7d",args:{period:"week",days:7,limit:10}};
