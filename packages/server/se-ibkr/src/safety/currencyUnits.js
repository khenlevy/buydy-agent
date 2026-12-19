import { upperTrim } from "../shared/text.js";

/** Major-currency family of a quote currency (GBp/GBX → GBP, ZAC → ZAR, ILA → ILS, CNH → CNY). */
export function quoteFamily(currency) {
  const raw = String(currency || "").trim();
  if (!raw) return "";
  if (raw === "GBp") return "GBP";
  const upper = raw.toUpperCase();
  if (upper === "GBX" || upper === "GBP") return "GBP";
  if (upper === "ZAC" || upper === "ZAR") return "ZAR";
  if (upper === "ILA") return "ILS";
  if (upper === "CNH") return "CNY";
  return upper;
}

/** Minor-unit quotes are 100 per major unit. GBP, ZAR and ILS are already major. */
function minorUnitsPerMajor(currency) {
  const raw = String(currency || "").trim();
  if (!raw) return 1;
  if (raw === "GBp") return 100;
  const upper = raw.toUpperCase();
  if (upper === "GBX" || upper === "ZAC" || upper === "ILA") return 100;
  return 1;
}

/**
 * Multiply an order price by this to land in the contract's unit.
 * GBP → GBX is 100. GBX → GBP is 0.01. Unrelated currencies stay put.
 *
 * @param {string} orderCurrency
 * @param {string} contractCurrency
 * @returns {number}
 */
export function contractUnitFactor(orderCurrency, contractCurrency) {
  const orderFamily = quoteFamily(orderCurrency);
  const contractFamily = quoteFamily(contractCurrency);
  if (!orderFamily || !contractFamily || orderFamily !== contractFamily) return 1;
  const orderMinor = minorUnitsPerMajor(orderCurrency);
  const contractMinor = minorUnitsPerMajor(contractCurrency);
  if (orderMinor === contractMinor) return 1;
  return contractMinor / orderMinor;
}

const MINOR_QUOTE_CURRENCY = Object.freeze({ GBP: "GBX", ZAR: "ZAC", ILS: "ILA" });

/**
 * The unit a contract's prices and ticks are in. London, Johannesburg and Tel Aviv contracts
 * name the major currency but carry `priceMagnifier: 100`: IBKR quotes and takes limits in
 * pence, cents and agorot (read live 2026-12-17: TEVA 13130, MNP 15756, VOD 123).
 *
 * @param {{ currency?: string, rules?: { priceMagnifier?: number } }|null} contractInfo
 */
export function contractQuoteCurrency(contractInfo) {
  const currency = upperTrim(contractInfo?.currency);
  return Number(contractInfo?.rules?.priceMagnifier) === 100
    ? MINOR_QUOTE_CURRENCY[currency] || currency
    : currency;
}

/** True when a contract's currency is quoted in hundredths on its home exchange. */
export function hasMinorQuoteUnit(currency) {
  return Object.hasOwn(MINOR_QUOTE_CURRENCY, quoteFamily(currency));
}

/** Scale a positive price by `factor`; anything else is returned unchanged. */
export function scaleContractPrice(value, factor) {
  const n = Number(value);
  if (!Number.isFinite(n) || !(n > 0) || factor === 1) return value;
  return n * factor;
}

/** True when either side is blank, they are equal, share a quote family, or are CNY/CNH. */
export function normalizeCurrencyPairMatch(a, b) {
  const ca = upperTrim(a);
  const cb = upperTrim(b);
  if (!ca || !cb) return true;
  if (ca === cb) return true;
  if (quoteFamily(a) && quoteFamily(a) === quoteFamily(b)) return true;
  if ((ca === "CNY" && cb === "CNH") || (ca === "CNH" && cb === "CNY")) return true;
  return false;
}
