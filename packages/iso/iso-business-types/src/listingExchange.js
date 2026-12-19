/** Listing exchange suffix from `CODE.EXCHANGE` (e.g. VNA.BE → BE, PLD.US → US). */
export function listingExchangeFromSymbol(symbol) {
  if (typeof symbol !== 'string') return '';
  const trimmed = symbol.trim();
  const separator = trimmed.lastIndexOf('.');
  if (separator < 0 || separator === trimmed.length - 1) return '';
  return trimmed.slice(separator + 1).toUpperCase();
}

/**
 * MSCI developed markets minus the United States (ISO 3166-1 alpha-2).
 * `GB` includes EODHD `UK`. Used to drop EM developers that dominate a raw
 * “not .US” Real Estate slice.
 */
export const DEVELOPED_EX_US_COUNTRY_ISOS = Object.freeze([
  'AT',
  'AU',
  'BE',
  'CA',
  'CH',
  'DE',
  'DK',
  'ES',
  'FI',
  'FR',
  'GB',
  'HK',
  'IE',
  'IL',
  'IT',
  'JP',
  'NL',
  'NO',
  'NZ',
  'PT',
  'SE',
  'SG',
]);

/** MSCI developed including the US — allied West for Greenland/US critical-minerals comps. */
export const DEVELOPED_ALLIED_COUNTRY_ISOS = Object.freeze([
  ...DEVELOPED_EX_US_COUNTRY_ISOS,
  'US',
]);

const COUNTRY_ISO_ALIASES = Object.freeze({
  UK: 'GB',
  GBR: 'GB',
  DEU: 'DE',
  USA: 'US',
  FRA: 'FR',
  NLD: 'NL',
  CHE: 'CH',
  JPN: 'JP',
  AUS: 'AU',
  CAN: 'CA',
  IRL: 'IE',
  ISR: 'IL',
  ITA: 'IT',
  ESP: 'ES',
  SWE: 'SE',
  NOR: 'NO',
  DNK: 'DK',
  FIN: 'FI',
  BEL: 'BE',
  AUT: 'AT',
  PRT: 'PT',
  SGP: 'SG',
  HKG: 'HK',
  NZL: 'NZ',
  MEX: 'MX',
  BRA: 'BR',
  CHN: 'CN',
  IND: 'IN',
  KOR: 'KR',
  TWN: 'TW',
  ZAF: 'ZA',
});

/** EODHD suffix → issuer country when `General.CountryISO` is missing. */
const LISTING_EXCHANGE_TO_COUNTRY_ISO = Object.freeze({
  US: 'US',
  LSE: 'GB',
  LON: 'GB',
  PA: 'FR',
  AS: 'NL',
  SW: 'CH',
  VX: 'CH',
  TO: 'CA',
  V: 'CA',
  HK: 'HK',
  TSE: 'JP',
  T: 'JP',
  JP: 'JP',
  AU: 'AU',
  AX: 'AU',
  ASX: 'AU',
  NZ: 'NZ',
  ST: 'SE',
  OL: 'NO',
  CO: 'DK',
  HE: 'FI',
  IR: 'IE',
  LS: 'PT',
  MC: 'ES',
  MI: 'IT',
  MIL: 'IT',
  BR: 'BE',
  VI: 'AT',
  XETRA: 'DE',
  DE: 'DE',
  F: 'DE',
  BE: 'DE',
  DU: 'DE',
  HA: 'DE',
  HN: 'DE',
  MU: 'DE',
  STU: 'DE',
  HM: 'DE',
  SGX: 'SG',
  SG: 'SG',
  SI: 'SG',
  TA: 'IL',
  TLV: 'IL',
  MX: 'MX',
  MXK: 'MX',
  SA: 'BR',
  SAO: 'BR',
  JSE: 'ZA',
  JO: 'ZA',
  NSE: 'IN',
  NS: 'IN',
  KO: 'KR',
  KQ: 'KR',
  KS: 'KR',
  TW: 'TW',
  TWO: 'TW',
  TWSE: 'TW',
  SHG: 'CN',
  SH: 'CN',
  SS: 'CN',
  SHE: 'CN',
  SZ: 'CN',
});

/**
 * Primary venues beat regional German quotes. Metric richness still wins first
 * so VNA.DU (has numbers) beats VNA.BE (often empty).
 */
const LISTING_VENUE_PRIORITY = Object.freeze({
  XETRA: 100,
  DE: 96,
  LSE: 92,
  PA: 90,
  AS: 88,
  SW: 86,
  TO: 84,
  HK: 82,
  TSE: 80,
  T: 80,
  AU: 78,
  AX: 78,
  SGX: 76,
  SG: 76,
  ST: 70,
  OL: 70,
  CO: 70,
  HE: 70,
  IR: 70,
  LS: 70,
  MC: 70,
  MI: 70,
  BR: 70,
  VI: 70,
  TA: 68,
  F: 50,
  BE: 22,
  DU: 22,
  HA: 20,
  HN: 20,
  MU: 18,
  STU: 18,
  HM: 16,
});

export function normalizeCountryIso(value) {
  if (typeof value !== 'string') return '';
  const raw = value.trim().toUpperCase();
  if (!raw) return '';
  return COUNTRY_ISO_ALIASES[raw] || raw;
}

export function inferCountryIsoFromListing(exchange) {
  const suffix =
    typeof exchange === 'string' ? exchange.trim().toUpperCase() : '';
  if (!suffix) return '';
  return LISTING_EXCHANGE_TO_COUNTRY_ISO[suffix] || '';
}

/** Regional indicator flag for a two-letter ISO country code. */
export function flagEmojiFromCountryIso(iso) {
  const code = normalizeCountryIso(iso);
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(
    ...[...code].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65),
  );
}

/** ISO values that may be stored for one normalized country (`GB` also matches `UK`). */
export function storedCountryIsoVariants(iso) {
  const normalized = normalizeCountryIso(iso);
  if (!normalized) return [];
  const variants = new Set([normalized]);
  for (const [alias, target] of Object.entries(COUNTRY_ISO_ALIASES)) {
    if (target === normalized) variants.add(alias);
  }
  return [...variants];
}

/** EODHD symbol suffixes whose issuer country is one of `isos`. */
export function listingSuffixesForCountryIsos(isos = []) {
  const wanted = new Set(
    (Array.isArray(isos) ? isos : [])
      .map((iso) => normalizeCountryIso(iso))
      .filter(Boolean),
  );
  if (!wanted.size) return [];
  return Object.entries(LISTING_EXCHANGE_TO_COUNTRY_ISO)
    .filter(([, country]) => wanted.has(country))
    .map(([suffix]) => suffix);
}

export function resolveCompanyCountryIso(company) {
  const fromField = normalizeCountryIso(
    company?.countryISO ?? company?.countryIso,
  );
  if (fromField) return fromField;
  return inferCountryIsoFromListing(listingExchangeFromSymbol(company?.symbol));
}

function toIsoSet(values) {
  if (!Array.isArray(values)) return new Set();
  return new Set(
    values
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => normalizeCountryIso(value))
      .filter(Boolean),
  );
}

/**
 * Drop listings whose exchange suffix is in the exclude list (e.g. US).
 * Empty exclude list means keep every listing.
 */
export function companyPassesListingExchangeExclude(
  company,
  excludeListingExchanges = [],
) {
  if (
    !Array.isArray(excludeListingExchanges) ||
    excludeListingExchanges.length === 0
  ) {
    return true;
  }
  const excluded = new Set(
    excludeListingExchanges
      .filter((value) => typeof value === 'string' && value.trim())
      .map((value) => value.trim().toUpperCase()),
  );
  if (excluded.size === 0) return true;
  const exchange = listingExchangeFromSymbol(company?.symbol);
  return !excluded.has(exchange);
}

/** Keep only issuers whose resolved country is in the allowlist. */
export function companyPassesCountryIsoInclude(
  company,
  includeCountryIsos = [],
) {
  const allowed = toIsoSet(includeCountryIsos);
  if (allowed.size === 0) return true;
  return allowed.has(resolveCompanyCountryIso(company));
}

/** Drop issuers whose resolved country is in the blocklist. */
export function companyPassesCountryIsoExclude(
  company,
  excludeCountryIsos = [],
) {
  const excluded = toIsoSet(excludeCountryIsos);
  if (excluded.size === 0) return true;
  const iso = resolveCompanyCountryIso(company);
  if (!iso) return true;
  return !excluded.has(iso);
}

export function countNumericRawMetrics(company) {
  const raw = company?.raw;
  if (!raw || typeof raw !== 'object') return 0;
  let count = 0;
  for (const value of Object.values(raw)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      count += 1;
    }
  }
  return count;
}

export function listingVenuePriority(exchange) {
  const suffix =
    typeof exchange === 'string' ? exchange.trim().toUpperCase() : '';
  return LISTING_VENUE_PRIORITY[suffix] ?? 10;
}

/** 1 when the scanner marked this row the company's main listing, -1 a duplicate, 0 unknown. */
function listingRoleRank(company) {
  const role = company?.listingRole;
  if (!role || typeof role !== 'object') return 0;
  if (role.isPrimary === true) return 1;
  if (role.isPrimary === false) return -1;
  return 0;
}

export function pickPreferredIssuerListing(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }
  return [...candidates].sort((left, right) => {
    const roleDiff = listingRoleRank(right) - listingRoleRank(left);
    if (roleDiff !== 0) return roleDiff;
    const rawDiff =
      countNumericRawMetrics(right) - countNumericRawMetrics(left);
    if (rawDiff !== 0) return rawDiff;
    const venueDiff =
      listingVenuePriority(listingExchangeFromSymbol(right?.symbol)) -
      listingVenuePriority(listingExchangeFromSymbol(left?.symbol));
    if (venueDiff !== 0) return venueDiff;
    const capLeft = Number(left?.marketCap);
    const capRight = Number(right?.marketCap);
    const leftOk = Number.isFinite(capLeft);
    const rightOk = Number.isFinite(capRight);
    if (leftOk && rightOk && capRight !== capLeft) {
      return capRight - capLeft;
    }
    return String(left?.symbol || '').localeCompare(
      String(right?.symbol || ''),
    );
  })[0];
}

/**
 * Group key for one issuer: the scanner's main listing when stored (it also joins an
 * ADR to its home line), else ISIN, otherwise ticker base + country
 * (collapses VNA.BE/DU/HA/HN without waiting on API `isin`).
 */
export function issuerDedupeKey(company) {
  const primary =
    typeof company?.listingRole?.primarySymbol === 'string'
      ? company.listingRole.primarySymbol.trim().toUpperCase()
      : '';
  if (primary) return `primary:${primary}`;
  const isin =
    typeof company?.isin === 'string' ? company.isin.trim().toUpperCase() : '';
  if (isin) return `isin:${isin}`;
  const symbol =
    typeof company?.symbol === 'string' ? company.symbol.trim() : '';
  const exchange = listingExchangeFromSymbol(symbol);
  const base = (
    exchange && symbol.length > exchange.length + 1
      ? symbol.slice(0, symbol.length - exchange.length - 1)
      : symbol
  ).toUpperCase();
  const country = resolveCompanyCountryIso(company);
  if (base && country) return `local:${country}:${base}`;
  return `symbol:${symbol.toUpperCase()}`;
}

/**
 * One row per issuer. Prefers the scanner's main listing, then the quote with the most
 * numeric heatmap cells, then primary venue, then market cap.
 */
export function dedupeCompaniesByIsin(companies) {
  if (!Array.isArray(companies) || companies.length === 0) {
    return [];
  }
  const groups = new Map();
  for (const company of companies) {
    const key = issuerDedupeKey(company);
    const group = groups.get(key);
    if (group) {
      group.push(company);
    } else {
      groups.set(key, [company]);
    }
  }
  const picked = [];
  for (const group of groups.values()) {
    picked.push(pickPreferredIssuerListing(group));
  }
  return picked;
}

function companyNameHaystack(company) {
  return `${company?.name || ''} ${company?.symbol || ''}`.toLowerCase();
}

export function companyMatchesNameKeywords(company, keywords = []) {
  if (!Array.isArray(keywords) || keywords.length === 0) return false;
  const haystack = companyNameHaystack(company);
  if (!haystack.trim()) return false;
  return keywords.some((keyword) => {
    if (typeof keyword !== 'string' || !keyword.trim()) return false;
    return haystack.includes(keyword.trim().toLowerCase());
  });
}

export function companyPassesNameKeywordInclude(
  company,
  includeNameKeywords = [],
) {
  if (!Array.isArray(includeNameKeywords) || includeNameKeywords.length === 0) {
    return true;
  }
  return companyMatchesNameKeywords(company, includeNameKeywords);
}

export function companyPassesNameKeywordExclude(
  company,
  excludeNameKeywords = [],
) {
  if (!Array.isArray(excludeNameKeywords) || excludeNameKeywords.length === 0) {
    return true;
  }
  return !companyMatchesNameKeywords(company, excludeNameKeywords);
}
