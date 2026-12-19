/** Listing-exchange and issuer-country scopes, plus the tracked country markets. */
import {
  DEVELOPED_ALLIED_COUNTRY_ISOS,
  DEVELOPED_EX_US_COUNTRY_ISOS,
} from '../listingExchange.js';

/** Shared developed ex-US listing / issuer filters (Housing + the five siblings). */
export const STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES = Object.freeze(['US']);
export const STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS =
  DEVELOPED_EX_US_COUNTRY_ISOS;
export const STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS = Object.freeze(['US']);

/** Allied West including the US — Greenland/US deal comps, still no China/EM. */
export const STOCK_HEATMAP_ALLIED_INCLUDE_COUNTRY_ISOS =
  DEVELOPED_ALLIED_COUNTRY_ISOS;

/** Mexican issuers. Kept for callers; the country-view list includes Mexico. */
export const STOCK_HEATMAP_MEXICO_INCLUDE_COUNTRY_ISOS = Object.freeze(['MX']);

/**
 * Tracked index markets (`TRACKED_INDEX_MARKETS`). One heatmap view per country.
 * Order matches the indexes catalog.
 */
export const STOCK_HEATMAP_COUNTRY_MARKETS = Object.freeze([
  Object.freeze({ iso: 'US', name: 'United States' }),
  Object.freeze({ iso: 'GB', name: 'United Kingdom' }),
  Object.freeze({ iso: 'IE', name: 'Ireland' }),
  Object.freeze({ iso: 'FR', name: 'France' }),
  Object.freeze({ iso: 'NL', name: 'Netherlands' }),
  Object.freeze({ iso: 'DE', name: 'Germany' }),
  Object.freeze({ iso: 'IT', name: 'Italy' }),
  Object.freeze({ iso: 'CH', name: 'Switzerland' }),
  Object.freeze({ iso: 'DK', name: 'Denmark' }),
  Object.freeze({ iso: 'NO', name: 'Norway' }),
  Object.freeze({ iso: 'BR', name: 'Brazil' }),
  Object.freeze({ iso: 'CN', name: 'China' }),
  Object.freeze({ iso: 'JP', name: 'Japan' }),
  Object.freeze({ iso: 'CA', name: 'Canada' }),
  Object.freeze({ iso: 'AU', name: 'Australia' }),
  Object.freeze({ iso: 'ES', name: 'Spain' }),
  Object.freeze({ iso: 'SE', name: 'Sweden' }),
  Object.freeze({ iso: 'FI', name: 'Finland' }),
  Object.freeze({ iso: 'BE', name: 'Belgium' }),
  Object.freeze({ iso: 'AT', name: 'Austria' }),
  Object.freeze({ iso: 'PT', name: 'Portugal' }),
  Object.freeze({ iso: 'IL', name: 'Israel' }),
  Object.freeze({ iso: 'ZA', name: 'South Africa' }),
  Object.freeze({ iso: 'HK', name: 'Hong Kong' }),
  Object.freeze({ iso: 'SG', name: 'Singapore' }),
  Object.freeze({ iso: 'IN', name: 'India' }),
  Object.freeze({ iso: 'KR', name: 'South Korea' }),
  Object.freeze({ iso: 'TW', name: 'Taiwan' }),
  Object.freeze({ iso: 'MX', name: 'Mexico' }),
]);

/** @deprecated Use STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES */
export const STOCK_HEATMAP_EX_US_REAL_ESTATE_EXCLUDE_EXCHANGES =
  STOCK_HEATMAP_EX_US_EXCLUDE_EXCHANGES;
/** @deprecated Use STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS */
export const STOCK_HEATMAP_EX_US_REAL_ESTATE_INCLUDE_COUNTRY_ISOS =
  STOCK_HEATMAP_EX_US_INCLUDE_COUNTRY_ISOS;
/** @deprecated Use STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS */
export const STOCK_HEATMAP_EX_US_REAL_ESTATE_EXCLUDE_COUNTRY_ISOS =
  STOCK_HEATMAP_EX_US_EXCLUDE_COUNTRY_ISOS;
