/**
 * The price-shock watchlist: stored numbers for names worth one live quote. The stocks API reads
 * it; the agent prices each name at its own broker and judges the shock locally
 * (`app-agent-cron` `liveShock.js`), so nothing one agent sees is written to shared data.
 */
import { latestAtrPoint } from "@buydy/iso-js";
import { finiteReading } from "../shared/numbers.js";
import { NEAR_BAR_MIN_UPSIDE } from "./liveShock.js";

/** Most near-bar names one request returns, highest stored upside first. */
export const SHOCK_WATCH_LIMIT = 200;

const PROJECTION = Object.freeze({
  symbol: 1,
  "metrics.valuationDCF": 1,
  "metrics.CashROECurrent": 1,
  "metrics.CfoToNetIncomeCurrent": 1,
  "metrics.FCFConversionCurrent": 1,
});

/**
 * Fair value in the listing's own currency, the unit of the broker's price and of ATR.
 * `fairValue` is USD, so a non-USD listing needs the scanner's `quoteFairValue`. Without it the
 * name is left out: USD is never compared with a native price.
 */
export function listingFairValue(valuation) {
  const currency = String(valuation?.metadata?.priceCurrency || "USD")
    .trim()
    .toUpperCase();
  const fair = finiteReading(
    currency === "USD"
      ? (valuation?.fairValue ?? valuation?.fairValuePerShare)
      : valuation?.quoteFairValue
  );
  return fair != null && fair > 0 ? fair : null;
}

async function bySymbol(collection, symbols, projection) {
  const docs = await collection.find({ symbol: { $in: symbols } }, { projection }).toArray();
  return new Map(docs.map((doc) => [doc.symbol, doc]));
}

/**
 * High-quality, cash-positive names on `exchanges` near the buy bar. A name without a fair value
 * in its own currency or without a stored ATR is left out.
 *
 * @param {{ collection: Function }} db the product database
 * @param {string[]} exchanges cleaned exchange keys
 */
export async function readShockWatchRows(db, exchanges) {
  if (!exchanges.length) return [];
  const docs = await db
    .collection("metrics")
    .find(
      {
        exchange: { $in: exchanges },
        "metrics.valuationDCF.quality": "HIGH",
        "metrics.valuationDCF.upsidePct": { $gte: NEAR_BAR_MIN_UPSIDE },
        "metrics.CashROECurrent": { $gt: 0 },
        "metrics.CfoToNetIncomeCurrent": { $gt: 0 },
        "metrics.FCFConversionCurrent": { $gt: 0 },
      },
      { projection: PROJECTION }
    )
    .sort({ "metrics.valuationDCF.upsidePct": -1 })
    .limit(SHOCK_WATCH_LIMIT)
    .toArray();
  const symbols = docs.map((doc) => doc.symbol).filter(Boolean);
  if (!symbols.length) return [];
  // The broker contract is found by ISIN and currency: a ticker alone can name another company.
  const [identities, technicals] = await Promise.all([
    bySymbol(db.collection("fundamentals"), symbols, {
      symbol: 1,
      "fundamentals.General.ISIN": 1,
      "fundamentals.General.CurrencyCode": 1,
    }),
    bySymbol(db.collection("technicals"), symbols, {
      symbol: 1,
      "indicators.atr": 1,
      "technicals.indicators.atr": 1,
    }),
  ]);
  const rows = [];
  for (const doc of docs) {
    const valuation = doc.metrics?.valuationDCF || {};
    const tech = technicals.get(doc.symbol);
    const fairValue = listingFairValue(valuation);
    const atr14 = latestAtrPoint(tech?.technicals?.indicators?.atr ?? tech?.indicators?.atr);
    if (fairValue == null || atr14 == null) continue;
    const general = identities.get(doc.symbol)?.fundamentals?.General || {};
    rows.push({
      symbol: String(doc.symbol).toUpperCase(),
      isin: general.ISIN || null,
      currency: general.CurrencyCode || null,
      fairValue,
      storedUpside: finiteReading(valuation.upsidePct),
      quality: valuation.quality,
      cashRoe: finiteReading(doc.metrics?.CashROECurrent),
      cfoToNetIncome: finiteReading(doc.metrics?.CfoToNetIncomeCurrent),
      fcfConversion: finiteReading(doc.metrics?.FCFConversionCurrent),
      atr14,
    });
  }
  return rows;
}
