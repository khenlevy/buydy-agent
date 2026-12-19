import { finitePositive } from "../../shared/numbers.js";
import { scaleMinorQuoteCompany } from "./minorQuoteScale.js";

/** An ATR wider than this share of the price is a bad reading, not volatility. */
const MAX_ATR_SHARE = 0.5;

function isUsdListing(price) {
  return String(price?.priceCurrency || "USD").toUpperCase() === "USD";
}

/**
 * A stored technical (ATR, 52-week high) in the same USD units as `price.limitPrice`.
 * EODHD stores technicals in the listing's own currency, so a foreign listing is converted:
 * by `price.fxToUsd` when known, else by its ratio to the 50-day average times the USD price,
 * else by its ratio to the listing-currency price (`nativeLimitPrice`) times the USD price.
 * Null when none is known. A USD listing returns the stored value.
 *
 * @param {object|null} company deep-dive company
 * @param {{ limitPrice?: number|null, nativeLimitPrice?: number|null, priceCurrency?: string,
 *   fxToUsd?: number|null }} price
 * @param {string} key technicals key, e.g. `atr14` or `52WeekHigh`
 */
export function usdTechnical(company, price, key) {
  const tech = scaleMinorQuoteCompany(company)?.technicals || {};
  const fallback = key === "atr14" ? company?.metrics?.atr14 : undefined;
  const raw = finitePositive(tech[key] ?? fallback);
  if (raw == null) return null;
  if (isUsdListing(price)) return raw;
  const fx = finitePositive(price?.fxToUsd);
  if (fx != null) return raw * fx;
  const ma50 = finitePositive(tech["50DayMA"]);
  const usd = finitePositive(price?.limitPrice);
  const base = ma50 ?? finitePositive(price?.nativeLimitPrice);
  return base != null && usd != null ? (raw / base) * usd : null;
}

/**
 * ATR(14) in USD price units, or null when it cannot be converted or is not believable.
 *
 * @param {object|null} company
 * @param {{ limitPrice?: number|null, nativeLimitPrice?: number|null, priceCurrency?: string,
 *   fxToUsd?: number|null }} price
 */
export function usdAtr(company, price) {
  const atr = usdTechnical(company, price, "atr14");
  if (atr == null) return null;
  const usd = finitePositive(price?.limitPrice);
  return usd != null && atr / usd > MAX_ATR_SHARE ? null : atr;
}
