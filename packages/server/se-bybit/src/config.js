const DEFAULT_TESTNET_BASE = "https://api-testnet.bybit.com";
const DEFAULT_MAINNET_BASE = "https://api.bybit.com";
const DEFAULT_DEMO_BASE = "https://api-demo.bybit.com";

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveBybitConfig(env = process.env) {
  const tradingMode = String(env.BYBIT_TRADING_MODE || env.AGENT_BYBIT_TRADING_MODE || "testnet")
    .trim()
    .toLowerCase();
  const explicitBase = String(env.BYBIT_API_BASE_URL || "")
    .trim()
    .replace(/\/+$/, "");
  let baseUrl = explicitBase;
  if (!baseUrl) {
    if (tradingMode === "live" || tradingMode === "mainnet") baseUrl = DEFAULT_MAINNET_BASE;
    else if (tradingMode === "demo") baseUrl = DEFAULT_DEMO_BASE;
    else baseUrl = DEFAULT_TESTNET_BASE;
  }
  const apiKey = String(env.BYBIT_API_KEY || "").trim();
  const apiSecret = String(env.BYBIT_API_SECRET || "").trim();
  const recvWindow = Number(env.BYBIT_RECV_WINDOW) || 5000;
  const quoteCoin = String(env.BYBIT_QUOTE_COIN || "USDT")
    .trim()
    .toUpperCase();
  const accountType = String(env.BYBIT_ACCOUNT_TYPE || "UNIFIED")
    .trim()
    .toUpperCase();
  return {
    baseUrl,
    tradingMode,
    apiKey,
    apiSecret,
    recvWindow,
    quoteCoin,
    accountType,
    hasCredentials: Boolean(apiKey && apiSecret),
  };
}
