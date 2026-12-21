/**
 * The market reader this process trades against. The trader binds its API data provider once per
 * cycle; shadow writers deep in the research store read through it instead of a database.
 * Unbound (a unit test, the stocks API) means no market reads: shadow fields stay null.
 */
let bound = null;

/** @param {object|null} reader anything with the `createDbMarketReader` methods */
export function bindMarketReader(reader) {
  bound = reader && typeof reader === "object" ? reader : null;
  return bound;
}

export function boundMarketReader() {
  return bound;
}
