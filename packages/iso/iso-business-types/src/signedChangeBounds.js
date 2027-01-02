/**
 * Guard bound, in percent, for the change and growth metrics of values that can be
 * negative or cross zero: net debt, net debt / EBITDA, EBITDA, EBIT and FCF margins, and
 * the debt-to-equity changes. Their percent change has no natural floor or ceiling (net
 * debt turning into net cash is below -100; a tiny base gives millions), so the old
 * -100 to 1,000 bounds stored 29% of one run as null (1,441 stocks, prod 2027-01-02).
 * Ranks use the order of values, not their size. A value past this bound is broken
 * input, stored as null with `out_of_schema_range`.
 */
export const SIGNED_CHANGE_PERCENT_LIMIT = 1000000;
