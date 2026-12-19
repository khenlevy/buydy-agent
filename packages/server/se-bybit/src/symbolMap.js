/** Static Buydy ticker → Bybit spot symbol hints (extend as TradFi listings grow). */
const SPOT_OVERRIDES = Object.freeze({
  "BTC.US": "BTCUSDT",
  "BTC.BYBIT": "BTCUSDT",
  "ETH.US": "ETHUSDT",
  "ETH.BYBIT": "ETHUSDT",
});

function splitBuydySymbol(buydySymbol) {
  const raw = String(buydySymbol || "")
    .trim()
    .toUpperCase();
  if (!raw) return { ticker: "", exchange: "" };
  if (!raw.includes(".")) return { ticker: raw, exchange: "" };
  const parts = raw.split(".");
  const exchange = parts.pop() || "";
  const ticker = parts.join(".");
  return { ticker, exchange };
}

/**
 * @param {string} buydySymbol
 * @param {string} [quoteCoin]
 */
export function guessBybitSpotSymbol(buydySymbol, quoteCoin = "USDT") {
  const clean = String(buydySymbol || "")
    .trim()
    .toUpperCase();
  if (SPOT_OVERRIDES[clean]) return SPOT_OVERRIDES[clean];
  if (clean.endsWith("USDT") && !clean.includes(".")) return clean;
  const { ticker, exchange } = splitBuydySymbol(clean);
  if (!ticker) return "";
  if (exchange === "BYBIT") return `${ticker}${quoteCoin}`;
  return `${ticker}${quoteCoin}`;
}

/**
 * Resolve a tradable Bybit spot symbol using instruments-info when available.
 *
 * @param {string} buydySymbol
 * @param {Set<string>} knownSpotSymbols upper-case Bybit symbols
 * @param {string} [quoteCoin]
 */
export function resolveBybitSpotSymbol(buydySymbol, knownSpotSymbols, quoteCoin = "USDT") {
  const candidates = [
    guessBybitSpotSymbol(buydySymbol, quoteCoin),
    `${splitBuydySymbol(buydySymbol).ticker}X${quoteCoin}`,
    `${splitBuydySymbol(buydySymbol).ticker}${quoteCoin}`,
  ]
    .map((s) => String(s || "").toUpperCase())
    .filter(Boolean);
  const unique = [...new Set(candidates)];
  for (const symbol of unique) {
    if (knownSpotSymbols.has(symbol)) return symbol;
  }
  return unique[0] || "";
}
