/**
 * Same country list and order as the stock heatmap country views
 * (`STOCK_HEATMAP_COUNTRY_MARKETS`). ETFs are US-listed, so each view
 * filters by the geography label (what the fund holds), not the listing exchange.
 */

export function etfCountrySlug(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function etfScreenerCountryViewId(name) {
  return `__system:etf-screener-${etfCountrySlug(name)}__`;
}

export function etfHeatmapCountryViewId(name) {
  return `__system:etf-heatmap-${etfCountrySlug(name)}__`;
}

/** @type {ReadonlyArray<{ iso: string, name: string, labelId: string }>} */
export const ETF_COUNTRY_MARKETS = Object.freeze([
  Object.freeze({ iso: "US", name: "United States", labelId: "us" }),
  Object.freeze({ iso: "GB", name: "United Kingdom", labelId: "uk" }),
  Object.freeze({ iso: "IE", name: "Ireland", labelId: "ireland" }),
  Object.freeze({ iso: "FR", name: "France", labelId: "france" }),
  Object.freeze({ iso: "NL", name: "Netherlands", labelId: "netherlands" }),
  Object.freeze({ iso: "DE", name: "Germany", labelId: "germany" }),
  Object.freeze({ iso: "IT", name: "Italy", labelId: "italy" }),
  Object.freeze({ iso: "CH", name: "Switzerland", labelId: "switzerland" }),
  Object.freeze({ iso: "DK", name: "Denmark", labelId: "denmark" }),
  Object.freeze({ iso: "NO", name: "Norway", labelId: "norway" }),
  Object.freeze({ iso: "BR", name: "Brazil", labelId: "brazil" }),
  Object.freeze({ iso: "CN", name: "China", labelId: "china" }),
  Object.freeze({ iso: "JP", name: "Japan", labelId: "japan" }),
  Object.freeze({ iso: "CA", name: "Canada", labelId: "canada" }),
  Object.freeze({ iso: "AU", name: "Australia", labelId: "australia" }),
  Object.freeze({ iso: "ES", name: "Spain", labelId: "spain" }),
  Object.freeze({ iso: "SE", name: "Sweden", labelId: "sweden" }),
  Object.freeze({ iso: "FI", name: "Finland", labelId: "finland" }),
  Object.freeze({ iso: "BE", name: "Belgium", labelId: "belgium" }),
  Object.freeze({ iso: "AT", name: "Austria", labelId: "austria" }),
  Object.freeze({ iso: "PT", name: "Portugal", labelId: "portugal" }),
  Object.freeze({ iso: "IL", name: "Israel", labelId: "israel" }),
  Object.freeze({ iso: "ZA", name: "South Africa", labelId: "south-africa" }),
  Object.freeze({ iso: "HK", name: "Hong Kong", labelId: "hong-kong" }),
  Object.freeze({ iso: "SG", name: "Singapore", labelId: "singapore" }),
  Object.freeze({ iso: "IN", name: "India", labelId: "india" }),
  Object.freeze({ iso: "KR", name: "South Korea", labelId: "south-korea" }),
  Object.freeze({ iso: "TW", name: "Taiwan", labelId: "taiwan" }),
  Object.freeze({ iso: "MX", name: "Mexico", labelId: "mexico" }),
]);

/** Regional buckets that make a US-tagged fund international, not a US book. */
const US_REGION_EXCLUDES = Object.freeze([
  "global",
  "emerging-markets",
  "developed-ex-us",
  "europe",
  "latin-america",
  "pacific-ex-japan",
  "africa",
  "middle-east",
  "asean",
  "nordics",
  "frontier-markets",
]);

/**
 * Leveraged funds distort a country book. The US label also matches almost
 * every US-listed ETF, so that view drops other country and region tags.
 * @param {{ iso: string, labelId: string }} market
 * @returns {string[]}
 */
export function etfCountryViewExcludeLabels(market) {
  const excludes = ["leveraged"];
  if (market.iso !== "US") return excludes;
  const otherCountries = ETF_COUNTRY_MARKETS.filter((entry) => entry.iso !== "US").map(
    (entry) => entry.labelId
  );
  return [...excludes, ...US_REGION_EXCLUDES, ...otherCountries];
}
