export const IBKR_DEFAULT_GATEWAY_URL = "https://127.0.0.1:5055";

/** IBKR SSO login path (use `https://localhost:5055` in the browser — not 127.0.0.1 — for cookie compatibility). */
/** `ip2loc=on` matches IBKR gateway / ibeam defaults (not a country code). */
export const IBKR_GATEWAY_LOGIN_PATH = "/sso/Login?forwardTo=22&RL=1&ip2loc=on";

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/**
 * Map Buydy exchange suffixes (`AAPL.US`, `TEL.OL`, `0G8C.LSE`) to IBKR primary exchange hints.
 */
export const BUYDY_TO_IBKR_EXCHANGE_MAP = Object.freeze({
  US: ["SMART", "NASDAQ", "NYSE", "ARCA", "AMEX", "BATS", "ISLAND", "IEX", "TXSE"],
  OL: ["OSE"],
  XOSL: ["OSE"],
  LSE: ["LSE", "LSEETF"],
  LON: ["LSE", "LSEETF"],
  IR: ["ISE"],
  XDUB: ["ISE"],
  CO: ["CPH", "OMXC"],
  XCSE: ["CPH", "OMXC"],
  ST: ["SFB", "OMXS"],
  XSTO: ["SFB", "OMXS"],
  HE: ["HEX", "OMXH"],
  XHEL: ["HEX", "OMXH"],
  PA: ["SBF"],
  XPAR: ["SBF"],
  AS: ["AEB"],
  XAMS: ["AEB"],
  BR: ["EBR", "ENEXT.BE"],
  XBRU: ["EBR", "ENEXT.BE"],
  DE: ["IBIS", "IBIS2", "XETRA", "FWB"],
  XETRA: ["IBIS", "IBIS2", "XETRA", "FWB"],
  F: ["FWB", "IBIS"],
  DU: ["IBIS", "IBIS2", "XETRA", "FWB"],
  HA: ["IBIS", "IBIS2", "XETRA", "FWB"],
  HN: ["IBIS", "IBIS2", "XETRA", "FWB"],
  MU: ["IBIS", "IBIS2", "XETRA", "FWB"],
  STU: ["IBIS", "IBIS2", "XETRA", "FWB"],
  HM: ["IBIS", "IBIS2", "XETRA", "FWB"],
  MI: ["BVME"],
  MIL: ["BVME"],
  MC: ["BM"],
  XMAD: ["BM"],
  VI: ["VSE"],
  XWBO: ["VSE"],
  LS: ["BVL"],
  XLIS: ["BVL"],
  SW: ["EBS", "SWX"],
  XSWX: ["EBS", "SWX"],
  VX: ["EBS", "SWX"],
  TO: ["TSE", "VENTURE"],
  V: ["VENTURE", "TSE"],
  AU: ["ASX"],
  AX: ["ASX"],
  ASX: ["ASX"],
  HK: ["SEHK"],
  XHKG: ["SEHK"],
  SG: ["SGX"],
  SGX: ["SGX"],
  SI: ["SGX"],
  SHG: ["SEHKNTL"],
  SH: ["SEHKNTL"],
  SS: ["SEHKNTL"],
  SHE: ["SEHKSZSE"],
  SZ: ["SEHKSZSE"],
  KO: ["KRX", "KSE"],
  KS: ["KRX", "KSE"],
  KQ: ["KOSDAQ", "KRX", "KSE"],
  TSE: ["TSEJ"],
  T: ["TSEJ"],
  JP: ["TSEJ"],
  TW: ["TWSE"],
  TWSE: ["TWSE"],
  TWO: ["TPEX", "TWSE"],
  NSE: ["NSE"],
  NS: ["NSE"],
  MX: ["MEXI"],
  MXK: ["MEXI"],
  SA: ["BOVESPA", "B3", "BVMF"],
  SAO: ["BOVESPA", "B3", "BVMF"],
  JSE: ["JSE"],
  JO: ["JSE"],
  TA: ["TASE"],
  TLV: ["TASE"],
});

export const IBKR_EXCHANGE_TO_BUYDY_SUFFIX = Object.freeze({
  NASDAQ: "US",
  NYSE: "US",
  ARCA: "US",
  AMEX: "US",
  BATS: "US",
  ISLAND: "US",
  IEX: "US",
  OSE: "OL",
  LSE: "LSE",
  LSEETF: "LSE",
  ISE: "IR",
  CPH: "CO",
  OMXC: "CO",
  SFB: "ST",
  OMXS: "ST",
  HEX: "HE",
  OMXH: "HE",
  SBF: "PA",
  AEB: "AS",
  EBR: "BR",
  "ENEXT.BE": "BR",
  IBIS: "XETRA",
  IBIS2: "XETRA",
  XETRA: "XETRA",
  FWB: "XETRA",
  BVME: "MI",
  BM: "MC",
  VSE: "VI",
  BVL: "LS",
  EBS: "SW",
  SWX: "SW",
  TSE: "TO",
  VENTURE: "TO",
  ASX: "AU",
  SEHK: "HK",
  SGX: "SG",
  SEHKNTL: "SHG",
  SEHKSZSE: "SHE",
  KRX: "KO",
  KSE: "KO",
  KOSDAQ: "KQ",
  TSEJ: "TSE",
  TWSE: "TW",
  TPEX: "TWO",
  NSE: "NSE",
  MEXI: "MX",
  BOVESPA: "SA",
  B3: "SA",
  BVMF: "SA",
  JSE: "JSE",
  TASE: "TA",
});

const KNOWN_BUYDY_SUFFIXES = new Set([
  ...Object.keys(BUYDY_TO_IBKR_EXCHANGE_MAP),
  ...Object.values(IBKR_EXCHANGE_TO_BUYDY_SUFFIX),
]);

/**
 * IBKR class shares arrive as `MAERSK.A`. A dotted ticker whose tail is a
 * known Buydy exchange (`ALV.DE`) is already canonical. A one-letter tail is
 * the share class (`MAERSK.A` → `MAERSK-A`) and still needs the venue suffix.
 *
 * @param {string} rawTicker
 * @returns {{ ticker: string, knownExchange: boolean, opaqueDotted: boolean }}
 */
export function normalizeIbkrTicker(rawTicker) {
  const dot = rawTicker.lastIndexOf(".");
  if (dot <= 0) return { ticker: rawTicker, knownExchange: false, opaqueDotted: false };
  const head = rawTicker.slice(0, dot);
  const tail = rawTicker.slice(dot + 1);
  if (KNOWN_BUYDY_SUFFIXES.has(tail)) {
    return { ticker: rawTicker, knownExchange: true, opaqueDotted: false };
  }
  if (tail.length === 1 && /^[A-Z]$/.test(tail) && !head.includes(".")) {
    return { ticker: `${head}-${tail}`, knownExchange: false, opaqueDotted: false };
  }
  return { ticker: rawTicker, knownExchange: false, opaqueDotted: true };
}

const CURRENCY_DEFAULT_BUYDY_SUFFIX = Object.freeze({
  USD: "US",
  AUD: "AU",
  HKD: "HK",
  SGD: "SG",
  KRW: "KO",
  JPY: "TSE",
  TWD: "TW",
  INR: "NSE",
  NOK: "OL",
  DKK: "CO",
  SEK: "ST",
  CHF: "SW",
  GBP: "LSE",
  GBX: "LSE",
  CAD: "TO",
  MXN: "MX",
  BRL: "SA",
  ZAR: "JSE",
  ILS: "TA",
});

/**
 * Reconstructs canonical `TICKER.EXCHANGE` (`G13.SG`, `600170.SHG`, `0303.HK`, `003555.KO`, `AAPL.US`)
 * from an IBKR position or open-order payload so `positionIdentity` always sees `mapped: true`.
 *
 * @param {object} row
 * @param {Map<number, string>} [conidToSymbol]
 * @returns {string|null}
 */
export function mapIbkrContractToBuydySymbol(row = {}, conidToSymbol = null) {
  const conid = Number(row.conid);
  if (conidToSymbol && Number.isFinite(conid) && conidToSymbol.has(conid)) {
    return conidToSymbol.get(conid);
  }
  const rawTickerInput = String(row.ticker || row.symbol || row.contractDesc || "")
    .trim()
    .toUpperCase()
    .split(/\s+/)[0];
  if (!rawTickerInput) return null;
  const parsedTicker = normalizeIbkrTicker(rawTickerInput);
  if (parsedTicker.knownExchange || parsedTicker.opaqueDotted) return rawTickerInput;
  const rawTicker = parsedTicker.ticker;

  const rawEx = String(row.listingExchange || row.exchange || "")
    .trim()
    .toUpperCase();
  const currency = String(row.currency || "")
    .trim()
    .toUpperCase();

  let suffix = IBKR_EXCHANGE_TO_BUYDY_SUFFIX[rawEx] || null;
  if (!suffix && (currency === "CNH" || currency === "CNY")) {
    suffix = /^[03]/.test(rawTicker) ? "SHE" : "SHG";
  }
  if (!suffix && currency) {
    suffix = CURRENCY_DEFAULT_BUYDY_SUFFIX[currency] || null;
  }
  if (!suffix) return rawTicker;

  let ticker = rawTicker;
  if (suffix === "HK" && /^\d{1,3}$/.test(ticker)) {
    ticker = ticker.padStart(4, "0");
  } else if (
    (suffix === "KO" || suffix === "KQ" || suffix === "SHE" || suffix === "SHG") &&
    /^\d{1,5}$/.test(ticker)
  ) {
    ticker = ticker.padStart(6, "0");
  }
  return `${ticker}.${suffix}`;
}

function parseCsvSet(raw) {
  if (typeof raw !== "string" || !raw.trim()) return new Set();
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Ensures IBKR Client Portal Gateway traffic never leaves loopback unless
 * explicitly allowlisted for an internal Docker container host in future deployments.
 *
 * @param {string} gatewayUrl
 * @param {{ allowRemoteHost?: boolean, allowedHosts?: Iterable<string> }} [options]
 */
export function assertIbkrGatewayHost(gatewayUrl, options = {}) {
  let parsed;
  try {
    parsed = new URL(gatewayUrl);
  } catch {
    const err = new Error(`Invalid IBKR gateway URL: ${gatewayUrl}`);
    err.code = "IBKR_INVALID_URL";
    throw err;
  }

  const host = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(host)) {
    return parsed;
  }

  const allowRemote = Boolean(options.allowRemoteHost);
  const allowedSet = new Set(
    Array.from(options.allowedHosts || [], (h) => String(h).toLowerCase())
  );
  if (allowRemote && (allowedSet.size === 0 || allowedSet.has(host))) {
    return parsed;
  }

  const err = new Error(
    `Security gate blocked non-loopback IBKR gateway "${host}". Keep IBKR Gateway bound to 127.0.0.1 or set IBKR_ALLOW_REMOTE_HOST=true with IBKR_ALLOWED_HOSTS=${host}.`
  );
  err.code = "IBKR_NON_LOOPBACK_BLOCKED";
  throw err;
}

/**
 * The run context picks the account. Paper mode must be a paper account.
 * Live mode must be a live account. There is no second switch.
 *
 * @param {string} accountId
 * @param {"paper" | "live"} tradingMode
 */
/** IBKR paper accounts carry a DU (individual) or DF (advisor) prefix; live accounts never do. */
export function isIbkrPaperAccountId(accountId) {
  const normalized = String(accountId || "")
    .trim()
    .toUpperCase();
  return normalized.startsWith("DU") || normalized.startsWith("DF");
}

export function assertTradingModeAccountMatch(accountId, tradingMode = "paper") {
  const normalized = String(accountId || "")
    .trim()
    .toUpperCase();
  if (!normalized) {
    const err = new Error("IBKR_ACCOUNT_ID is required");
    err.code = "IBKR_ACCOUNT_ID_REQUIRED";
    throw err;
  }

  const isPaperAccount = isIbkrPaperAccountId(normalized);

  if (tradingMode === "paper" && !isPaperAccount) {
    const err = new Error(
      `Safety block: IBKR_TRADING_MODE is "paper", but account "${normalized}" does not have a paper prefix (DU*/DF*). Refusing to proceed.`
    );
    err.code = "IBKR_PAPER_MODE_MISMATCH";
    throw err;
  }

  if (tradingMode === "live" && isPaperAccount) {
    const err = new Error(
      `Safety block: IBKR_TRADING_MODE is "live", but account "${normalized}" is a paper account (DU*/DF*).`
    );
    err.code = "IBKR_LIVE_MODE_MISMATCH";
    throw err;
  }

  return normalized;
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function resolveIbkrConfig(env = process.env) {
  const gatewayUrl = (
    (typeof env.IBKR_GATEWAY_URL === "string" && env.IBKR_GATEWAY_URL.trim()) ||
    IBKR_DEFAULT_GATEWAY_URL
  ).replace(/\/+$/, "");
  const accountId =
    (typeof env.IBKR_ACCOUNT_ID === "string" && env.IBKR_ACCOUNT_ID.trim().toUpperCase()) || "";
  const tradingMode =
    String(env.IBKR_TRADING_MODE || "paper")
      .trim()
      .toLowerCase() === "live"
      ? "live"
      : "paper";
  const allowRemoteHost = env.IBKR_ALLOW_REMOTE_HOST === "true";
  const allowedHosts = parseCsvSet(env.IBKR_ALLOWED_HOSTS);
  const timeoutMs = Number(env.IBKR_TIMEOUT_MS) > 0 ? Number(env.IBKR_TIMEOUT_MS) : 20_000;
  const maxOrdersPerHour =
    Number(env.IBKR_MAX_ORDERS_PER_HOUR) > 0 ? Number(env.IBKR_MAX_ORDERS_PER_HOUR) : 12;
  const orderSymbolCooldownMs =
    Number(env.IBKR_ORDER_SYMBOL_COOLDOWN_MS) >= 0
      ? Number(env.IBKR_ORDER_SYMBOL_COOLDOWN_MS)
      : 15 * 60 * 1000;

  assertIbkrGatewayHost(gatewayUrl, { allowRemoteHost, allowedHosts });

  return {
    gatewayUrl,
    accountId,
    tradingMode,
    allowRemoteHost,
    allowedHosts: [...allowedHosts],
    timeoutMs,
    maxOrdersPerHour,
    orderSymbolCooldownMs,
  };
}
