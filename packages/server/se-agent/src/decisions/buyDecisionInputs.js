import { loadSingleCompanyFromDeepDive } from "./portfolioManager.js";
import { finiteReading } from "../shared/numbers.js";

/**
 * Dollar value of a local market cap. A rate of 1 on a non-USD listing is not a conversion.
 * @param {number|null} localCap
 * @param {number|null} fxRate
 * @param {string} priceCurrency
 */
export function marketCapUsdFromStoredFx(localCap, fxRate, priceCurrency) {
  const local = Number(localCap);
  const fx = Number(fxRate);
  if (!Number.isFinite(local) || local <= 0) return null;
  const curr = String(priceCurrency || "USD")
    .trim()
    .toUpperCase();
  if (!curr || curr === "USD") return local;
  if (!Number.isFinite(fx) || fx <= 0 || fx > 20) return null;
  if (Math.abs(fx - 1) < 1e-6) return null;
  return local * fx;
}

function text(value) {
  const s = String(value || "").trim();
  return s || null;
}

/**
 * The only facts the buy rule reads for identity and liquidity.
 * ISIN is `company.isin` (fundamentals.General.ISIN), else `listing.isin` (exchange_symbols.Isin).
 * EODHD sends no ISIN for most US stocks since December 2026; `identity` (name, FIGI, LEI, CIK)
 * is what the broker then checks the contract against.
 * Dollar cap is the stored USD cap, otherwise the local cap times a real rate.
 * A rate of 1 on a foreign listing leaves `marketCapUsd` null.
 *
 * @param {object|null} company Deep-dive company
 */
export function resolveBuyDecisionInputs(company) {
  const profile = company?.company || {};
  const meta = company?.metrics?.valuationDCF?.metadata || company?.models?.dcf?.metadata || {};
  const priceCurrency =
    text(meta.priceCurrency || profile.currency || company?.listing?.currency) || "USD";
  // Listing currency → USD. `fxRate` is the statement currency's rate, so it converts a
  // listing-currency cap only when statements are in the listing currency.
  const statementCurrency = text(meta.statementCurrency || meta.sourceCurrency)?.toUpperCase();
  const crossCurrency =
    Boolean(statementCurrency) && statementCurrency !== priceCurrency.toUpperCase();
  const fxRate =
    finiteReading(meta.quoteFxToUsd) ?? (crossCurrency ? null : finiteReading(meta.fxRate));
  const marketCapLocal = finiteReading(profile.marketCapLocal);
  const listedCap = finiteReading(company?.listing?.cap ?? profile.marketCap);
  const converted = marketCapUsdFromStoredFx(marketCapLocal, fxRate, priceCurrency);
  const isin = text(profile.isin) || text(company?.listing?.isin) || text(company?.isin);
  const isinSource = text(profile.isin)
    ? "company.isin"
    : text(company?.listing?.isin)
      ? "listing.isin"
      : text(company?.isin)
        ? "company.isin"
        : null;
  const adv = finiteReading(company?.metrics?.AverageDailyDollarVolume20Usd);
  const atr14 = finiteReading(company?.technicals?.atr14 ?? company?.metrics?.atr14);

  return {
    isin,
    isinSource,
    identity: {
      name: text(profile.name) || text(company?.listing?.name),
      figi: text(company?.corporate?.openFigi),
      lei: text(company?.corporate?.lei),
      cik: text(company?.corporate?.cik),
    },
    marketCapUsd: listedCap != null ? listedCap : converted,
    marketCapSource:
      listedCap != null
        ? "listing.cap"
        : converted != null
          ? "company.marketCapLocal*fxRate"
          : null,
    marketCapLocal,
    fxRate,
    priceCurrency,
    averageDailyDollarVolume20Usd: adv,
    advSource: adv != null ? "metrics.AverageDailyDollarVolume20Usd" : null,
    atr14,
  };
}

/** An ISIN, or a FIGI with a name: enough for the broker to confirm which company this is. */
export function hasShareIdentity(inputs) {
  return Boolean(inputs?.isin || (inputs?.identity?.figi && inputs.identity.name));
}

/**
 * Gaps visible on the decision inputs before an order is sized.
 * Liquidity is unknown when dollar volume is missing, whatever the company's size.
 *
 * @param {object|null} inputs
 * @returns {string[]}
 */
export function buyInputGaps(inputs) {
  const gaps = [];
  if (!hasShareIdentity(inputs)) gaps.push("isin_unresolved");
  const adv = Number(inputs?.averageDailyDollarVolume20Usd);
  if (!(adv > 0)) gaps.push("liquidity_unknown");
  if (inputs?.atr14 !== undefined && !(Number(inputs.atr14) > 0)) gaps.push("missing_atr");
  return gaps;
}

/**
 * Load each name once and attach `decisionInputs`. Does not place an order.
 *
 * @param {object} provider
 * @param {Array<object>} rows
 */
export async function attachPrecomputedInputs(provider, rows) {
  const prepared = [];
  for (const row of rows || []) {
    let company = null;
    try {
      company = await loadSingleCompanyFromDeepDive(provider, row?.symbol);
    } catch {
      company = null;
    }
    prepared.push({ ...row, decisionInputs: resolveBuyDecisionInputs(company) });
  }
  return prepared;
}

/**
 * One refusal row. The decision inputs are the facts the rule saw.
 *
 * @param {object} result
 */
export function buyRefusalRecord(result = {}) {
  const reasonCodes = [
    ...new Set(
      [result.reason, ...(Array.isArray(result.reasons) ? result.reasons : [])].filter(Boolean)
    ),
  ];
  return {
    at: new Date().toISOString(),
    symbol: result.symbol || null,
    reason: result.reason || null,
    reasonCodes,
    inputs: result.inputs || null,
    error: result.error || null,
    ...(result.requestedShares != null ? { requestedShares: result.requestedShares } : {}),
    ...(result.lotSize != null ? { lotSize: result.lotSize } : {}),
    ...(result.minSize != null ? { minSize: result.minSize } : {}),
    ...(result.venueReason
      ? {
          venueReason: result.venueReason,
          exchange: result.exchange || null,
          ibkrMessage: result.ibkrMessage || null,
        }
      : {}),
  };
}
