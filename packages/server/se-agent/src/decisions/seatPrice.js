import { majorCurrencyForQuote } from "@buydy/iso-business-types";
import { extractStoredCompanyPrice } from "./portfolio/storedCompanyPrice.js";
import { finitePositive } from "../shared/numbers.js";

/** Currency of a stored valuation's share price, as the rate table names it (GBX → GBP). */
function rateCurrencyOf(dcf) {
  const raw = String(dcf?.metadata?.priceCurrency || "").trim();
  return raw ? String(majorCurrencyForQuote(raw) || raw).toUpperCase() : null;
}

/**
 * Listing currency → USD for valuations that carry no rate of their own, from
 * `exchanges.fxRates`. The same source the company API reads.
 *
 * @param {{ collection: Function }} db
 * @param {Array<object|null|undefined>} valuations stored `valuationDCF` objects
 * @returns {Promise<Map<string, number>>}
 */
export async function loadListingFxRates(db, valuations) {
  const needed = [
    ...new Set(
      valuations
        .filter((dcf) => dcf && finitePositive(dcf.metadata?.quoteFxToUsd) == null)
        .map(rateCurrencyOf)
        .filter((currency) => /^[A-Z]{3}$/.test(currency || "") && currency !== "USD")
    ),
  ];
  const rates = new Map();
  if (!needed.length) return rates;
  const exchanges = db.collection("exchanges");
  for (const currency of needed) {
    const path = `fxRates.${currency}.rate`;
    const host = await exchanges.findOne({ [path]: { $gt: 0 } }, { projection: { [path]: 1 } });
    const rate = finitePositive(host?.fxRates?.[currency]?.rate);
    if (rate != null) rates.set(currency, rate);
  }
  return rates;
}

/**
 * USD share price behind a stored valuation, or null when it cannot be priced.
 *
 * @param {object|null|undefined} dcf stored `valuationDCF`
 * @param {Map<string, number>} rates from {@link loadListingFxRates}
 * @returns {number|null}
 */
export function seatPriceUsd(dcf, rates) {
  if (!dcf) return null;
  const listed = dcf.metadata?.priceCurrency || null;
  const currency = rateCurrencyOf(dcf);
  const inMajorUnits = String(dcf.metadata?.priceUnit || "").toLowerCase() === "major";
  const price = extractStoredCompanyPrice({
    metrics: { valuationDCF: dcf },
    listing: { currency: listed },
    exchangeInfo: {
      currency: inMajorUnits ? listed : currency,
      fxToUsd: rates.get(currency) ?? null,
    },
  });
  return price?.limitPrice ?? null;
}
