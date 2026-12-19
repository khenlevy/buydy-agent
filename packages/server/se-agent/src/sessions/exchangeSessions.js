import {
  getEffectiveCloseTime,
  getMarketSessionStatus,
  getSymbolSessionStatus,
  getZonedDateParts,
  isTradingDay,
  lookupStockExchangeSession,
  minutesUntilNextSessionOpen,
  minutesUntilSessionClose,
  parseExchangeFromSymbol,
  resolveSessionFromSymbol,
  STOCK_EXCHANGE_SESSION_DEFS,
} from "@buydy/iso-opening-hours";
import { zonedDateTimeToDate } from "@buydy/iso-opening-hours/zonedTime";

function compactStatus(status) {
  if (!status) return null;
  return {
    isOpen: Boolean(status.isOpen),
    reason: status.reason || null,
    message: status.message || null,
    holidayName: status.holidayName || null,
  };
}

const CONTINENT_BY_EXCHANGE = Object.freeze({
  US: "Americas",
  TO: "Americas",
  MX: "Americas",
  SA: "Americas",
  LSE: "Europe",
  IR: "Europe",
  PA: "Europe",
  AS: "Europe",
  XETRA: "Europe",
  MI: "Europe",
  SW: "Europe",
  CO: "Europe",
  OL: "Europe",
  BR: "Europe",
  MC: "Europe",
  ST: "Europe",
  HE: "Europe",
  VI: "Europe",
  LS: "Europe",
  JSE: "Africa",
  TA: "Asia",
  AU: "Oceania",
  HK: "Asia",
  TSE: "Asia",
  SHG: "Asia",
  SHE: "Asia",
  SGX: "Asia",
  NSE: "Asia",
  KO: "Asia",
  TWSE: "Asia",
});

/**
 * Suffixes such as BE and F share a venue with BR and XETRA.
 * The trace groups those as one market and uses the catalog region name.
 *
 * @param {string} suffix
 * @returns {{ exchange: string, region: string, continent: string }}
 */
export function exchangeLabel(suffix) {
  const key = String(suffix || "")
    .trim()
    .toUpperCase();
  const def = lookupStockExchangeSession(key);
  const exchange = String(def?.exchangeCode || key).toUpperCase();
  return {
    exchange,
    region: def?.region || exchange || key,
    continent: CONTINENT_BY_EXCHANGE[exchange] || "",
  };
}

/**
 * Session for a Buydy symbol (`AAPL.US`) using the same exchange catalog as the dashboard.
 * Unknown suffixes stay `known: false` and are not treated as closed.
 *
 * @param {string} symbol
 * @param {Date} [at]
 */
export function symbolExchangeSession(symbol, at = new Date(), options = {}) {
  const clean = String(symbol || "")
    .trim()
    .toUpperCase();
  if (options.alwaysOpen) {
    return {
      symbol: clean,
      exchange: "BYBIT",
      known: true,
      isOpen: true,
      reason: "bybit_24_7",
      message: null,
      holidayName: null,
    };
  }
  const exchange = parseExchangeFromSymbol(clean);
  const known = Boolean(lookupStockExchangeSession(exchange));
  if (!known) {
    return {
      symbol: clean,
      exchange: exchange ? String(exchange).toUpperCase() : null,
      known: false,
      isOpen: null,
      reason: "unknown_exchange",
      message: null,
      holidayName: null,
    };
  }
  return {
    symbol: clean,
    exchange: String(exchange).toUpperCase(),
    known: true,
    ...compactStatus(getSymbolSessionStatus(clean, at)),
  };
}

/**
 * Minutes until the symbol's next session open. Zero while that session is open.
 * Unknown venues return null.
 *
 * @param {string} symbol
 * @param {Date} [at]
 */
/**
 * Minutes until the symbol's session closes. Zero when that session is not open.
 * Unknown venues return null.
 *
 * @param {string} symbol
 * @param {Date} [at]
 */
export function minutesUntilSymbolCloses(symbol, at = new Date()) {
  const session = resolveSessionFromSymbol(symbol);
  if (!session) return null;
  const status = getSymbolSessionStatus(symbol, at);
  if (!status?.isOpen) return 0;
  const minutes = minutesUntilSessionClose(session, at);
  return Number.isFinite(minutes) ? minutes : 0;
}

export function minutesUntilSymbolOpens(symbol, at = new Date()) {
  const session = resolveSessionFromSymbol(symbol);
  if (!session) return null;
  const status = getSymbolSessionStatus(symbol, at);
  if (status?.isOpen) return 0;
  const minutes = minutesUntilNextSessionOpen(session, at);
  return Number.isFinite(minutes) ? minutes : null;
}

/**
 * One row per catalog exchange (US, OL, LSE, …) at `at`.
 *
 * @param {Date} [at]
 */
export function snapshotExchangeSessions(at = new Date()) {
  const seen = new Set();
  const rows = [];
  for (const [suffix, def] of Object.entries(STOCK_EXCHANGE_SESSION_DEFS)) {
    const exchange = String(def.exchangeCode || suffix).toUpperCase();
    if (seen.has(exchange)) continue;
    seen.add(exchange);
    const status = compactStatus(getSymbolSessionStatus(`PROBE.${suffix}`, at));
    rows.push({
      exchange,
      suffix: String(suffix).toUpperCase(),
      ...status,
    });
  }
  rows.sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || a.exchange.localeCompare(b.exchange));
  return rows;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function dateKeyFromParts(year, month, day) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

function lastCloseAt(session, at) {
  const parts = getZonedDateParts(session.timezone, at);
  const origin = Date.UTC(parts.year, parts.month - 1, parts.day);
  for (let ago = 0; ago <= 10; ago += 1) {
    const local = new Date(origin - ago * 24 * 60 * 60 * 1000);
    const year = local.getUTCFullYear();
    const month = local.getUTCMonth() + 1;
    const day = local.getUTCDate();
    const dateKey = dateKeyFromParts(year, month, day);
    const weekday = WEEKDAYS[local.getUTCDay()];
    if (!isTradingDay(session, weekday, dateKey)) continue;
    const close = getEffectiveCloseTime(session, dateKey);
    const closedAt = zonedDateTimeToDate(session.timezone, {
      year,
      month,
      day,
      hour: close.hour,
      minute: close.minute,
    });
    if (closedAt.getTime() <= at.getTime()) return closedAt;
  }
  return null;
}

/**
 * Open markets, the exchange that closed most recently, and the one that opens next.
 * One row per exchange code. Region comes from the stock session catalog.
 *
 * @param {Date} [at]
 */
export function exchangeRotation(at = new Date()) {
  const seen = new Set();
  const rows = [];
  for (const [suffix, def] of Object.entries(STOCK_EXCHANGE_SESSION_DEFS)) {
    const exchange = String(def.exchangeCode || suffix).toUpperCase();
    if (seen.has(exchange)) continue;
    seen.add(exchange);
    const probe = `PROBE.${suffix}`;
    const session = resolveSessionFromSymbol(probe);
    const status = getSymbolSessionStatus(probe, at);
    const open = Boolean(status?.isOpen);
    rows.push({
      exchange,
      region: def.region || exchange,
      timezone: session.timezone,
      isOpen: open,
      closesAt: open
        ? new Date(at.getTime() + (minutesUntilSessionClose(session, at) || 0) * 60_000)
        : null,
      closedAt: open ? null : lastCloseAt(session, at),
      opensAt: open
        ? null
        : new Date(at.getTime() + minutesUntilNextSessionOpen(session, at) * 60_000),
    });
  }
  const open = rows
    .filter((row) => row.isOpen)
    .sort((a, b) => a.closesAt - b.closesAt || a.exchange.localeCompare(b.exchange));
  const shut = rows.filter((row) => !row.isOpen);
  const previous =
    shut.filter((row) => row.closedAt).sort((a, b) => b.closedAt - a.closedAt)[0] || null;
  const upcoming = shut
    .filter((row) => row.opensAt)
    .sort((a, b) => a.opensAt - b.opensAt || a.exchange.localeCompare(b.exchange));
  return { open, previous, next: upcoming[0] || null, upcoming };
}

/**
 * Compact clock block injected into every trader cycle.
 *
 * @param {Array<{ exchange: string, isOpen?: boolean, message?: string|null }>} [rows]
 */
const TEXAS_TIME_ZONE = "America/Chicago";

/**
 * Wall clock for the operator in Texas. Market open/closed stays on each exchange clock.
 *
 * @param {Date} [at]
 */
export function formatTexasClock(at = new Date()) {
  const when = at.toLocaleString("en-US", {
    timeZone: TEXAS_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return `OPERATOR CLOCK (Texas, America/Chicago): ${when}. Use this for your own timing. Exchange open or closed below is the market clock.`;
}

/**
 * Minutes from `now` until `at`. Negative when `at` is in the past.
 * @param {Date|string|number} at
 * @param {Date} [now]
 */
export function minutesUntil(at, now = new Date()) {
  const when = at instanceof Date ? at : new Date(at || "");
  if (Number.isNaN(when.getTime())) return null;
  return (when.getTime() - now.getTime()) / 60_000;
}

function fmtSpanMinutes(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "<1m";
  const rounded = Math.max(1, Math.round(minutes));
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (h <= 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatExchangeSessionsForPrompt(rows, at = new Date()) {
  const effectiveRows = Array.isArray(rows) ? rows : snapshotExchangeSessions(at);
  const rotation = exchangeRotation(at);
  const closeByExchange = new Map(
    rotation.open.map((r, idx) => [r.exchange, { idx, closesAt: r.closesAt }])
  );

  const openRows = effectiveRows
    .filter((row) => row.isOpen)
    .slice()
    .sort((a, b) => {
      const aBybit = a.exchange === "BYBIT" ? 1 : 0;
      const bBybit = b.exchange === "BYBIT" ? 1 : 0;
      if (aBybit !== bBybit) return aBybit - bBybit;
      const ai = closeByExchange.get(a.exchange)?.idx ?? 9999;
      const bi = closeByExchange.get(b.exchange)?.idx ?? 9999;
      return ai - bi || String(a.exchange || "").localeCompare(String(b.exchange || ""));
    })
    .map((row) => {
      if (row.exchange === "BYBIT") return "BYBIT (24/7)";
      const closesAt = closeByExchange.get(row.exchange)?.closesAt;
      if (closesAt instanceof Date) {
        const minsLeft = minutesUntil(closesAt, at);
        return `${row.exchange} (closes in ${fmtSpanMinutes(minsLeft)})`;
      }
      return row.exchange;
    });

  const openingSoon = rotation.upcoming
    .filter((row) => {
      const mins = minutesUntil(row.opensAt, at);
      return mins > 0 && mins <= 90;
    })
    .map((row) => {
      const mins = minutesUntil(row.opensAt, at);
      return `${row.exchange} (opens in ${fmtSpanMinutes(mins)})`;
    });

  const closed = effectiveRows
    .filter((row) => !row.isOpen)
    .map((row) => (row.message ? `${row.exchange} (${row.message})` : row.exchange));

  const lines = [
    "EXCHANGE SESSIONS (authoritative clock from Buydy opening-hours catalog — prioritize open markets closing soonest):",
    `open: ${openRows.length ? openRows.join(", ") : "none"}`,
  ];
  if (openingSoon.length) {
    lines.push(`opening soon: ${openingSoon.join(", ")}`);
  }
  lines.push(`closed: ${closed.length ? closed.join(", ") : "none"}`);
  lines.push(
    "New previews and orders are allowed only when that symbol's exchange is open. Reviews of holdings are always allowed."
  );
  return lines.join("\n");
}

const SESSION_HEADER_PATTERN =
  /OPERATOR CLOCK \(Texas, America\/Chicago\):[\s\S]*?Reviews of holdings are always allowed\./;

export function buildLiveSessionHeader(at = new Date()) {
  return `${formatTexasClock(at)}\n\n${formatExchangeSessionsForPrompt(undefined, at)}`;
}

export function refreshPromptSessionHeader(promptText, at = new Date()) {
  const text = String(promptText || "");
  if (!SESSION_HEADER_PATTERN.test(text)) return text;
  return text.replace(SESSION_HEADER_PATTERN, buildLiveSessionHeader(at));
}

/**
 * Attach computed `session.isOpen` onto index-market payloads from the stocks API
 * (`timezone` + `workingHours`). Leaves an existing boolean `session.isOpen` alone.
 *
 * @param {unknown} payload
 * @param {Date} [at]
 */
function withComputedSession(market, at) {
  if (!market || typeof market !== "object") return market;
  if (market.session && typeof market.session.isOpen === "boolean") return market;
  if (!market.timezone && !market.workingHours && !market.exchangeCode) return market;
  let session = null;
  try {
    session = compactStatus(
      getMarketSessionStatus(
        {
          timezone: market.timezone,
          workingHours: market.workingHours,
          marketCode: market.marketCode,
          exchangeCode: market.exchangeCode,
        },
        at
      )
    );
  } catch {
    session = null;
  }
  return { ...market, session };
}

export function attachSessionsToIndexMarkets(payload, at = new Date()) {
  if (Array.isArray(payload)) {
    return payload.map((market) => withComputedSession(market, at));
  }
  if (payload && Array.isArray(payload.markets)) {
    return {
      ...payload,
      markets: payload.markets.map((market) => withComputedSession(market, at)),
    };
  }
  if (payload && typeof payload === "object" && (payload.timezone || payload.workingHours)) {
    return withComputedSession(payload, at);
  }
  return payload;
}
