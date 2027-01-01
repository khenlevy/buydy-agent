import { checkResult, ENTRY_DEFAULTS } from "./entryDefaults.js";
import { resolvePositionValueUsd } from "./portfolioManager.js";

export const MAX_INDUSTRY_HOLDINGS = 2;
export const MAX_INDUSTRY_WEIGHT_PCT = 10;

const THEME_RULES = Object.freeze([
  { id: "Uranium", pattern: /\buranium\b/i },
  { id: "Semiconductors", pattern: /\bsemiconductors?\b/i },
  { id: "Rare Earths", pattern: /\brare earths?\b/i },
  { id: "Battery Metals", pattern: /\b(?:lithium|cobalt|battery metals?)\b/i },
  { id: "Gold & PGMs", pattern: /\b(?:gold|platinum|palladium)\b/i },
]);

/**
 * EODHD labels a listing it has not classified "Other", mostly second listings of a company whose
 * main one has a sector (RHM.HA is Other, RHM.XETRA Industrials). That is no known sector.
 */
const UNCLASSIFIED_SECTOR = "Other";

/**
 * @param {unknown} value
 * @returns {string} the sector, or "" when it is not known
 */
export function knownSector(value) {
  const sector = String(value || "").trim();
  return sector === UNCLASSIFIED_SECTOR ? "" : sector;
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function normalizeIndustry(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Theme tags from the industry string and the company name. Word boundaries
 * keep Goldman out of the gold theme.
 *
 * @param {unknown} industry
 * @param {unknown} name
 * @returns {string[]}
 */
export function themeTags(industry, name) {
  const text = `${industry || ""} ${name || ""}`;
  return THEME_RULES.filter((theme) => theme.pattern.test(text)).map((theme) => theme.id);
}

function weightPct(usd, equity) {
  if (!Number.isFinite(usd) || !Number.isFinite(equity) || equity <= 0) return null;
  return (usd / equity) * 100;
}

/**
 * @param {{
 *   candidateSymbol?: string,
 *   topUp?: boolean,
 *   notionalUsd?: number|null,
 *   accountEquityUsd?: number|null,
 *   candidateSector?: string|null,
 *   candidateCountry?: string|null,
 *   holdings?: Array<{ mapped?: boolean, sector?: string|null, country?: string|null, marketValue?: number }>,
 *   maxSectorWeightPct?: number,
 *   maxCountryWeightPct?: number,
 * }} input
 */
export function evaluateConcentration(input = {}) {
  const equity = Number(input.accountEquityUsd);
  const notional = Number(input.notionalUsd) || 0;
  const candidateSector = knownSector(input.candidateSector);
  const candidateCountry = input.candidateCountry ? String(input.candidateCountry).trim() : "";
  const maxSector = Number(input.maxSectorWeightPct) || ENTRY_DEFAULTS.maxSectorWeightPct;
  const maxCountry = Number(input.maxCountryWeightPct) || ENTRY_DEFAULTS.maxCountryWeightPct;
  const maxHoldings = Number(input.maxSectorHoldings) || ENTRY_DEFAULTS.maxSectorHoldings;
  const holdings = Array.isArray(input.holdings) ? input.holdings : [];
  const reasons = [];
  const unmapped = holdings.filter((row) => row.mapped === false);

  if (!Number.isFinite(equity) || equity <= 0) {
    return checkResult(["sector_unknown"], { accountEquityUsd: null });
  }
  if (unmapped.length > 0) reasons.push("book_sector_unmapped");
  if (!candidateSector) reasons.push("sector_unknown");

  // A top-up adds dollars to a name that already has its place, so it does not need another one.
  const takesPlace = (row) => !(input.topUp === true && row.symbol === input.candidateSymbol);

  let sectorUsd = notional;
  let countryUsd = notional;
  let sectorHoldings = 0;
  for (const row of holdings) {
    if (row.mapped === false) continue;
    const value = resolvePositionValueUsd(row);
    if (candidateSector && row.sector && String(row.sector).trim() === candidateSector) {
      sectorUsd += value;
      if (takesPlace(row)) sectorHoldings += 1;
    }
    if (candidateCountry && row.country && String(row.country).trim() === candidateCountry) {
      countryUsd += value;
    }
  }

  const sectorPct = candidateSector ? weightPct(sectorUsd, equity) : null;
  const countryPct = candidateCountry ? weightPct(countryUsd, equity) : null;
  if (sectorHoldings >= maxHoldings) reasons.push("sector_concentration");
  if (sectorPct != null && sectorPct > maxSector) reasons.push("sector_concentration");
  if (countryPct != null && countryPct > maxCountry) reasons.push("country_concentration");

  const candidateIndustry = normalizeIndustry(input.candidateIndustry);
  const candidateThemes = themeTags(input.candidateIndustry, input.candidateName);
  const industryUsd = new Map();
  const industryCount = new Map();
  const themeUsd = new Map();
  const themeCount = new Map();
  for (const row of holdings) {
    if (row.mapped === false) continue;
    const value = resolvePositionValueUsd(row);
    const industry = normalizeIndustry(row.industry);
    if (industry) {
      if (takesPlace(row)) industryCount.set(industry, (industryCount.get(industry) || 0) + 1);
      industryUsd.set(industry, (industryUsd.get(industry) || 0) + value);
    }
    for (const theme of themeTags(row.industry, row.name)) {
      if (takesPlace(row)) themeCount.set(theme, (themeCount.get(theme) || 0) + 1);
      themeUsd.set(theme, (themeUsd.get(theme) || 0) + value);
    }
  }
  let industryHoldings = null;
  let industryPct = null;
  if (candidateIndustry) {
    industryHoldings = industryCount.get(candidateIndustry) || 0;
    industryPct = weightPct((industryUsd.get(candidateIndustry) || 0) + notional, equity);
    if (industryHoldings >= MAX_INDUSTRY_HOLDINGS) reasons.push("industry_concentration");
    if (industryPct != null && industryPct > MAX_INDUSTRY_WEIGHT_PCT) {
      reasons.push("industry_concentration");
    }
  }
  const themeHits = [];
  for (const theme of candidateThemes) {
    const holdingsInTheme = themeCount.get(theme) || 0;
    const themePct = weightPct((themeUsd.get(theme) || 0) + notional, equity);
    themeHits.push({ theme, holdings: holdingsInTheme, weightPct: themePct });
    if (holdingsInTheme >= MAX_INDUSTRY_HOLDINGS) reasons.push("theme_concentration");
    if (themePct != null && themePct > MAX_INDUSTRY_WEIGHT_PCT) reasons.push("theme_concentration");
  }

  return checkResult([...new Set(reasons)], {
    candidateSector: candidateSector || null,
    candidateCountry: candidateCountry || null,
    candidateIndustry: candidateIndustry || null,
    candidateThemes,
    sectorPct,
    countryPct,
    industryHoldings,
    industryPct,
    themeHits,
    unmappedCount: unmapped.length,
    maxSectorWeightPct: maxSector,
    sectorHoldings,
    maxSectorHoldings: maxHoldings,
    maxCountryWeightPct: maxCountry,
    maxIndustryHoldings: MAX_INDUSTRY_HOLDINGS,
    maxIndustryWeightPct: MAX_INDUSTRY_WEIGHT_PCT,
  });
}
