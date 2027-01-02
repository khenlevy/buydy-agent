/** Mongo tag for fundamentals/metrics synced from the EODHD US ETF catalog. */
export const ETF_US_LISTED_UNIVERSE = "etf_us_listed_eodhd";

/** Legacy whitelist universe (pre-migration docs may still exist). */
export const ETF_US_LISTED_UNIVERSE_LEGACY = "etf_us_listed_whitelist";

export const ETF_CATALOG_SOURCE = "eodhd_exchange_symbols";

export const US_ETF_EXCHANGE_CODE = "US";

/** EODHD exchange_symbols Type values treated as ETF catalog rows. */
export const ETF_CATALOG_EODHD_TYPES = Object.freeze(["ETF"]);

/** Set ETF_CATALOG_ENABLED=false to skip catalog sync jobs (legacy rollback). */
export function isEtfCatalogEnabled() {
  return process.env.ETF_CATALOG_ENABLED !== "false";
}

/** Mongo tag for fundamentals/metrics of Canadian-listed ETFs (Toronto and NEO, CAD units). */
export const ETF_CA_LISTED_UNIVERSE = "etf_ca_listed_eodhd";
