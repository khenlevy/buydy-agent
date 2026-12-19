/**
 * Small text helpers shared by the trace page and trace.txt.
 * Pure functions: no IO, no clock reads except where a date is passed in.
 */

/** Central time is the human clock for every trace line. */
export const TRACE_TIME_ZONE = "America/Chicago";

/** Short tool names shown on the page. A missing entry falls back to the raw tool name. */
export const TOOL_LABELS = {
  get_company_deep_dive: "deep dive",
  get_company_disclosures: "filings",
  get_metric_peer_evidence: "peer check",
  screen_stocks_heatmap: "stock screen",
  screen_etf_heatmap: "ETF screen",
  screen_etfs: "ETF screen",
  close_research_case: "close case",
  ask_buydy_interface: "catalog question",
  get_broker_account_and_positions: "account",
  get_exchange_session: "session",
  get_metric_and_view_catalog: "metric list",
  get_trader_memory: "memory",
  search_stocks_and_universe: "search",
  record_order_intent: "skip",
  assess_trade_decision: "assess",
  preview_limit_order: "preview",
  place_limit_order: "place",
};

/** @param {unknown} value */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** @param {unknown} value */
function squash(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @param {unknown} value
 * @param {number} [max]
 */
export function clip(value, max = 280) {
  const text = squash(value);
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

/**
 * Machine stamp the browser replaces with the viewer's clock.
 * `d` is date and time, `t` is time, `h` is hour and minute, `w` is weekday, hour and minute.
 */
export function localStamp(value, kind = "d") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `⟦${date.toISOString()}|${kind}⟧`;
}

/** @param {string|undefined|null} iso */
export function clock(iso) {
  return localStamp(iso, "d");
}

/**
 * Chicago reading of stamps, for the text trail. The page leaves the stamps for the browser.
 *
 * @param {string} text
 */
export function presentStamps(text) {
  return String(text).replace(/⟦([^|⟦⟧]+)\|(d|t|h|w)⟧/g, (_, iso, kind) => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const options =
      kind === "t" || kind === "h"
        ? {
            timeZone: TRACE_TIME_ZONE,
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "short",
          }
        : kind === "w"
          ? {
              timeZone: TRACE_TIME_ZONE,
              weekday: "short",
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "short",
            }
          : {
              timeZone: TRACE_TIME_ZONE,
              month: "short",
              day: "numeric",
              hour: "numeric",
              minute: "2-digit",
              timeZoneName: "short",
            };
    return new Intl.DateTimeFormat("en-US", options).format(date);
  });
}

/** @param {unknown} ms */
export function fmtMs(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1000) return `${Math.round(n)}ms`;
  const sec = n / 1000;
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min}m ${rem}s`;
}

/** Hours and minutes left, `0m` when nothing is left. */
export function leadTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0m";
  const mins = Math.max(0, Math.round(ms / 60000));
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  if (hours <= 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/** @param {unknown} text */
export function lastSentence(text) {
  const clean = squash(text);
  if (!clean) return "";
  const parts = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  return clip(parts[parts.length - 1] || clean, 140);
}

/** @param {unknown} value */
export function money(value) {
  if (value == null || value === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** @param {unknown} value */
export function countWords(value) {
  return Number(value || 0).toLocaleString("en-US");
}

/**
 * @param {number} done
 * @param {number} total
 */
export function share(done, total) {
  if (!total) return null;
  return Math.round((100 * done) / total);
}

/**
 * @param {Date|string|null|undefined} date
 * @param {string|null|undefined} timezone
 */
function zoneClock(date, timezone) {
  if (!date || !timezone) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

/** The viewer's clock first. The exchange's own clock stays in parentheses. */
export function clockPair(date, timezone) {
  const stamp = localStamp(date, "t");
  const market = zoneClock(date, timezone);
  if (!stamp) return "";
  if (!market) return stamp;
  return `${stamp} (${market})`;
}

/** First symbol a tool call names: `buydySymbol`, then `symbol`, then `symbols[0]`. */
export function argsSymbol(args = {}) {
  return (
    args.buydySymbol || args.symbol || (Array.isArray(args.symbols) ? args.symbols[0] : "") || ""
  );
}

/** Upper-cased symbol of one tool record, or "". */
export function toolSymbol(rec) {
  return String(argsSymbol(rec?.arguments || {})).toUpperCase();
}

/** `gateway ready` / `gateway logged out` from a cycle_start row, else "". */
export function gatewayWord(start) {
  if (start?.ibkrReady === false) return "gateway logged out";
  if (start?.ibkrReady === true) return "gateway ready";
  return "";
}

/** @param {Array<unknown>} parts */
export function dotJoin(parts) {
  return parts.filter(Boolean).join(" · ");
}

/** Newest-first search over a list. */
export function findLast(list, predicate) {
  const rows = list || [];
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    if (predicate(rows[i])) return rows[i];
  }
  return undefined;
}
