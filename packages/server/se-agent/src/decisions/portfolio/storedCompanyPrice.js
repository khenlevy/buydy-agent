import { finitePositive, finiteReading } from "../../shared/numbers.js";
import { round2, round4 } from "../../shared/rounding.js";
import { scaleMinorQuoteCompany } from "./minorQuoteScale.js";

/** Upside above this (499%) is not trusted to back out a USD price on a USD-statement listing. */
const MAX_TRUSTED_UPSIDE = 4.99;

/**
 * Slack around the stored 52-week band. The band is there to catch unit errors (pence read as
 * pounds, another currency's rate), which are several times off. It is not a limit on the price:
 * the stored band can lag, so a real new low or high sits a little outside it.
 */
const BAND_TOLERANCE = 0.3;

function insideBand(price, technicals, slack = BAND_TOLERANCE) {
  const low = finiteReading(technicals?.["52WeekLow"]);
  const high = finiteReading(technicals?.["52WeekHigh"]);
  if (low == null || high == null || high < low) return true;
  return price >= low * (1 - slack) && price <= high * (1 + slack);
}

/**
 * First candidate inside the 52-week band (with its tolerance), rounded. Mirrors an `a || b || c` chain:
 * a candidate that rounds to 0 falls through, and the last computed value is returned.
 */
function firstInsideBand(candidates, technicals, round, slack) {
  let picked = null;
  for (const candidate of candidates) {
    picked = candidate && insideBand(candidate, technicals, slack) ? round(candidate) : null;
    if (picked) return picked;
  }
  return picked;
}

function priceFromUpside(fair, upside, maxUpside = Infinity) {
  return fair != null && upside != null && upside > -1 && upside < maxUpside
    ? finitePositive(fair / (1 + upside))
    : null;
}

/**
 * True when the stored fair value was cut at the engine's ceiling (`fairValueMax`): the scenario
 * high is cut to the same number. The stored upside predates the cut, so a price backed out of
 * the two is too low (GS Retail, 2026-12-16: 14,619 KRW against a real 20,400).
 */
function isCappedFairValue(dcf) {
  const fair = finitePositive(dcf.fairValue);
  const high = finitePositive(dcf.range?.high);
  return fair != null && high != null && Math.abs(high - fair) <= fair * 1e-9;
}

function readPriceContext(company) {
  const dcf = company?.metrics?.valuationDCF || company?.models?.dcf || {};
  const meta = dcf.metadata || {};
  return {
    company,
    dcf,
    dcfCurrency: String(meta.currency || "USD").toUpperCase(),
    statementCurrency: String(meta.statementCurrency || meta.sourceCurrency || "").toUpperCase(),
    priceCurrency: String(meta.priceCurrency || company?.listing?.currency || "USD").toUpperCase(),
    rawFx: finitePositive(meta.fxRate),
    // Listing currency → USD and fair value in the listing currency, written by the scanner
    // since the valuation started carrying them. `fxRate` is the STATEMENT currency's rate.
    quoteFx: finitePositive(meta.quoteFxToUsd),
    quoteFair: finitePositive(dcf.quoteFairValue),
    rawTech: company?.technicals || {},
    fair: finitePositive(dcf.fairValue),
    upside: finiteReading(dcf.upsidePct),
    // A capped fair value gets no slack: its implied price must sit inside the stored band.
    bandSlack: isCappedFairValue(dcf) ? 0 : BAND_TOLERANCE,
  };
}

function isForeignListing(ctx) {
  return Boolean(ctx.priceCurrency) && ctx.priceCurrency !== "USD";
}

/**
 * Listing currency → USD. The valuation's quote rate, then the statement rate when
 * statements are in the listing currency, then the exchange rate when that exchange
 * deals in the listing currency.
 */
function listingFxRate(ctx) {
  if (ctx.quoteFx != null) return ctx.quoteFx;
  if (!isCrossCurrencyListing(ctx) && ctx.rawFx != null) return ctx.rawFx;
  const exchangeCurrency = String(ctx.company?.exchangeInfo?.currency || "").toUpperCase();
  const exchangeFx = finitePositive(ctx.company?.exchangeInfo?.fxToUsd);
  if (exchangeFx != null && exchangeCurrency === ctx.priceCurrency) return exchangeFx;
  return null;
}

/**
 * Listing and statements in two different non-USD currencies (e.g. EUR listing, DKK
 * statements): `fxRate` converts DKK, not EUR, and `originalFairValue` is in DKK.
 */
function isCrossCurrencyListing(ctx) {
  return (
    isForeignListing(ctx) &&
    Boolean(ctx.statementCurrency) &&
    ctx.statementCurrency !== "USD" &&
    ctx.statementCurrency !== ctx.priceCurrency
  );
}

/** e.g. 0303.HK: USD statements, HKD listing, fxRate=1. */
function isUsdStatementForeignListing(ctx) {
  return (
    ctx.dcfCurrency === "USD" &&
    isForeignListing(ctx) &&
    ctx.statementCurrency === "USD" &&
    (ctx.rawFx == null || ctx.rawFx === 1)
  );
}

function usdStatementForeignPrice(ctx) {
  const { dcf, fair, upside, rawTech, priceCurrency } = ctx;
  const nativeAvg = finitePositive(rawTech["50DayMA"]);
  const usdFromUpside = priceFromUpside(fair, upside, MAX_TRUSTED_UPSIDE);
  const impliedFx =
    usdFromUpside != null && nativeAvg != null && nativeAvg > 0 ? usdFromUpside / nativeAvg : null;
  // metadata.fxRate of 1 means the statements were already USD, not the quote rate.
  const storedQuoteFx = finitePositive(ctx.company?.exchangeInfo?.fxToUsd);
  const quoteFx = ctx.quoteFx ?? impliedFx ?? storedQuoteFx;
  // With a stored quote rate the listing price is the USD price converted back. The 50-day
  // average stands in only without one (PXT.TO, 2026-12-17: 23.91 CAD against a real 18.88).
  const nativeFromUpside =
    usdFromUpside != null && ctx.quoteFx != null ? usdFromUpside / ctx.quoteFx : null;
  // A withheld valuation has no upside; the scanner stores the listing price instead.
  const nativeCandidate =
    firstInsideBand(
      [nativeFromUpside, finitePositive(dcf.inputs?.currentPrice)],
      rawTech,
      round4,
      ctx.bandSlack
    ) ?? (nativeAvg && insideBand(nativeAvg, rawTech) ? round4(nativeAvg) : null);
  let usdLimit = null;
  if (usdFromUpside != null) usdLimit = round2(usdFromUpside);
  else if (nativeCandidate != null && quoteFx != null) usdLimit = round2(nativeCandidate * quoteFx);
  return {
    limitPrice: usdLimit,
    fairValue: fair != null ? round2(fair) : null,
    nativeLimitPrice: nativeCandidate,
    nativeFairValue:
      ctx.quoteFair != null
        ? round4(ctx.quoteFair)
        : fair != null && quoteFx != null && quoteFx > 0
          ? round4(fair / quoteFx)
          : null,
    priceCurrency,
    fxToUsd: quoteFx,
  };
}

function scaleReading(value, fx, read) {
  return read(value) != null ? Number(value) * fx : undefined;
}

/** Technicals in DCF (USD) units. Unchanged when no conversion applies. */
function technicalsInDcfUnits(rawTech, fxToDcf) {
  if (fxToDcf === 1) return rawTech;
  return {
    "52WeekLow": scaleReading(rawTech["52WeekLow"], fxToDcf, finiteReading),
    "52WeekHigh": scaleReading(rawTech["52WeekHigh"], fxToDcf, finiteReading),
    "50DayMA": scaleReading(rawTech["50DayMA"], fxToDcf, finitePositive),
  };
}

/** `dcf.currentPrice` is already USD; `dcf.inputs.currentPrice` is native and converts. */
function usdLimitPrice(ctx, fxToDcf) {
  const { dcf, fair, upside } = ctx;
  const technicals = technicalsInDcfUnits(ctx.rawTech, fxToDcf);
  const rawDirect = finitePositive(dcf.currentPrice ?? dcf.inputs?.currentPrice);
  const direct = rawDirect != null ? rawDirect * (dcf.currentPrice != null ? 1 : fxToDcf) : null;
  return firstInsideBand(
    [direct, priceFromUpside(fair, upside), finitePositive(technicals["50DayMA"])],
    technicals,
    round2,
    ctx.bandSlack
  );
}

function nativeFairValue(ctx, fxToDcf) {
  if (ctx.quoteFair != null) return ctx.quoteFair;
  // originalFairValue is in the statement currency: native only when that is the listing's.
  const original = isCrossCurrencyListing(ctx) ? null : finitePositive(ctx.dcf.originalFairValue);
  return original ?? (ctx.fair != null ? ctx.fair / fxToDcf : null);
}

function nativeLimitPrice(ctx, fxToDcf, nativeFairRaw) {
  const { dcf, upside, rawTech } = ctx;
  const nativeDirect =
    finitePositive(dcf.inputs?.currentPrice) ??
    (finitePositive(dcf.currentPrice) != null ? dcf.currentPrice / fxToDcf : null);
  return firstInsideBand(
    [nativeDirect, priceFromUpside(nativeFairRaw, upside), finitePositive(rawTech["50DayMA"])],
    rawTech,
    round4,
    ctx.bandSlack
  );
}

/**
 * Shared stored-price extractor used by both buy and sell execution.
 * Returns USD `limitPrice` / `fairValue` (for portfolio budget & risk gates) AND
 * `nativeLimitPrice` / `nativeFairValue` / `priceCurrency` / `fxToUsd` (for IBKR native-currency execution).
 * Never invents a price and never treats `upsidePct: null` as `0`.
 *
 * @param {object} company
 * @returns {{
 *   limitPrice: number|null,
 *   fairValue: number|null,
 *   nativeLimitPrice: number|null,
 *   nativeFairValue: number|null,
 *   priceCurrency: string,
 *   fxToUsd: number|null,
 * }}
 */
export function extractStoredCompanyPrice(company) {
  const ctx = readPriceContext(scaleMinorQuoteCompany(company));
  if (isUsdStatementForeignListing(ctx)) return usdStatementForeignPrice(ctx);

  const { fair, priceCurrency } = ctx;
  const fairValue = fair != null ? round2(fair) : null;
  const listingFx = listingFxRate(ctx);
  // DCF is already in the listing currency. Native prices stay in that currency;
  // the exchange (or quote) rate turns them into USD for the budget.
  if (
    isForeignListing(ctx) &&
    ctx.dcfCurrency === priceCurrency &&
    priceCurrency !== "USD" &&
    listingFx != null
  ) {
    const nativeFairRaw = nativeFairValue(ctx, 1);
    const nativeLimit = nativeLimitPrice(ctx, 1, nativeFairRaw);
    return {
      limitPrice: nativeLimit != null ? round2(nativeLimit * listingFx) : null,
      fairValue: fair != null ? round2(fair * listingFx) : null,
      nativeLimitPrice: nativeLimit,
      nativeFairValue: nativeFairRaw != null ? round4(nativeFairRaw) : null,
      priceCurrency,
      fxToUsd: listingFx,
    };
  }
  const fxToDcf =
    ctx.dcfCurrency === "USD" && isForeignListing(ctx) && listingFx != null ? listingFx : 1;

  if (isForeignListing(ctx) && fxToDcf === 1) {
    // Non-USD listing with no listing-currency FX rate (including a cross-currency row written
    // before `quoteFxToUsd` existed) — refuse rather than pricing with another currency's rate
    return {
      limitPrice: null,
      fairValue,
      nativeLimitPrice: null,
      nativeFairValue: null,
      priceCurrency,
      fxToUsd: null,
    };
  }

  const limitPrice = usdLimitPrice(ctx, fxToDcf);
  if (priceCurrency === "USD" || fxToDcf === 1) {
    return {
      limitPrice,
      fairValue,
      nativeLimitPrice: limitPrice,
      nativeFairValue: fairValue,
      priceCurrency: priceCurrency || "USD",
      fxToUsd: 1,
    };
  }

  const nativeFairRaw = nativeFairValue(ctx, fxToDcf);
  return {
    limitPrice,
    fairValue,
    nativeLimitPrice: nativeLimitPrice(ctx, fxToDcf, nativeFairRaw),
    nativeFairValue: nativeFairRaw != null ? round4(nativeFairRaw) : null,
    priceCurrency,
    fxToUsd: fxToDcf,
  };
}
