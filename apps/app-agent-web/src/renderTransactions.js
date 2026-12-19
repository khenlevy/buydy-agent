import { renderDataTable } from "@buydy/cl-table/render";
import { transactionOutcomeNote, transactionPhrase } from "@buydy/se-agent";
import { ensureSeeded, readTransactions } from "./traderFiles.js";
import { inWindow, modeOf, modeWindows, rowMode } from "./trace/accountView.js";
import { withDecisionWhy } from "./trace/orderWhy.js";
import { localStamp } from "./trace/traceFormat.js";

const VISIBLE = 3;
const KEEP = 40;

function clock(iso) {
  return localStamp(iso, "d");
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * @param {unknown} value
 */
function num(value) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", {
    maximumFractionDigits: 4,
  });
}

/**
 * @param {string} side
 */
function sideLabel(side) {
  return String(side || "").toUpperCase() === "SELL" ? "Sell" : "Buy";
}

/**
 * @param {string} status
 */
function statusLabel(status) {
  const key = String(status || "").toLowerCase();
  if (key === "filled") return "Filled";
  if (key === "refused") return "Refused";
  if (key === "cancelled") return "Cancelled";
  return "Working";
}

/**
 * @param {string} status
 */
function statusClass(status) {
  const key = String(status || "").toLowerCase();
  if (key === "filled") return "tx-filled";
  if (key === "refused" || key === "cancelled") return "tx-muted";
  return "tx-working";
}

/**
 * @param {Date} date
 */
function dayKey(date) {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * @param {object[]} rows
 * @param {Date} [now]
 */
function todaySummary(rows, now = new Date()) {
  const today = dayKey(now);
  let filled = 0;
  let working = 0;
  let refused = 0;
  let cancelled = 0;
  for (const row of rows) {
    if (!row?.at) continue;
    const when = new Date(row.at);
    if (Number.isNaN(when.getTime())) continue;
    if (dayKey(when) !== today) continue;
    const status = String(row.status || "").toLowerCase();
    if (status === "filled") filled += 1;
    else if (status === "working") working += 1;
    else if (status === "refused") refused += 1;
    else if (status === "cancelled") cancelled += 1;
  }
  const bits = [];
  if (filled) bits.push(`${filled} filled`);
  if (working) bits.push(`${working} working`);
  if (refused) bits.push(`${refused} refused`);
  if (cancelled) bits.push(`${cancelled} cancelled`);
  return bits.join(" · ");
}

/**
 * CSS for the blotter. Scoped with the .tx class.
 */
export function transactionsStyles() {
  return `
    section.tx { border: 1px solid #263140; border-left: 2px solid #5FA0FF; border-radius: 14px; background: #121820; padding: 14px; margin-top: 16px; }
    section.tx .panel-head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; margin-bottom: 10px; }
    section.tx .panel-head p { margin: 0; color: #8b98aa; font-size: 12px; }
    section.tx table { width: 100%; border-collapse: collapse; }
    section.tx th { text-align: left; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: #8b98aa; font-weight: 600; padding: 0 8px 6px; border-bottom: 1px solid #2a3646; }
    section.tx td { padding: 8px; border-bottom: 1px solid #1d2733; vertical-align: top; font-variant-numeric: tabular-nums; }
    section.tx tr.empty td { color: #6d7b8d; }
    section.tx .sym { font-weight: 680; color: #F8FAFC; white-space: nowrap; }
    section.tx .side-buy, section.tx .side-sell, section.tx .tx-filled, section.tx .tx-working, section.tx .tx-muted { display: inline-block; margin: 0 -8px; padding: 1px 8px; border-radius: 99px; font-size: 12px; white-space: nowrap; vertical-align: middle; }
    section.tx .side-buy, section.tx .tx-filled { color: #b7ebc8; background: #173226; }
    section.tx .side-sell { color: #ffd0b0; background: #3a241c; }
    section.tx .tx-working { color: #e6c07b; background: #2a2416; }
    section.tx .tx-muted { color: #8b98aa; background: #1c2633; }
    section.tx .why { color: #c5d0de; max-width: 420px; }
    section.tx .tx-status { display: inline-flex; align-items: center; gap: 6px; }
    section.tx .hint { margin: 0; }
  `;
}

function statusHint(reason) {
  const phrase = transactionPhrase(reason);
  const detail = transactionOutcomeNote(reason);
  if (phrase && detail && detail !== phrase) return `${phrase}\n${detail}`;
  return detail || phrase;
}

function hintButton(text) {
  const safe = esc(text).replace(/"/g, "&quot;").replace(/\n/g, "&#10;");
  if (!safe) return "";
  return `<button type="button" class="hint" aria-label="${safe}" data-hint="${safe}">i</button>`;
}

function orderColumns(modeWord = null) {
  return [
    { label: "When", html: (row) => esc(clock(row.at)) },
    {
      label: "Side",
      html: (row) => {
        const tone = String(row.side || "").toUpperCase() === "SELL" ? "side-sell" : "side-buy";
        return `<span class="${tone}">${esc(sideLabel(row.side))}</span>`;
      },
    },
    { label: "Symbol", className: "sym", html: (row) => esc(row.symbol || "") },
    { label: "Shares", html: (row) => esc(num(row.qty)) },
    { label: "Price", html: (row) => esc(num(row.price)) },
    { label: "Stop", html: (row) => esc(num(row.stop)) },
    {
      label: "Vs S&P",
      html: (row) => {
        const excess = Number(row.excessReturnPct);
        if (!Number.isFinite(excess)) return "—";
        const sign = excess > 0 ? "+" : "";
        return `${sign}${excess.toFixed(1)}%`;
      },
    },
    {
      label: "Status",
      html: (row) =>
        `<span class="tx-status"><span class="${statusClass(row.status)}">${esc(statusLabel(row.status))}</span>${hintButton(statusHint(row.reason))}</span>`,
    },
    {
      label: "Why",
      className: "why",
      html: (row) => {
        const book = modeWord ? modeWord(row) : "";
        const note = book ? ` <span class="tx-muted">(${esc(book)})</span>` : "";
        const why = String(row.why || "").trim();
        return `${esc(why || "—")}${note}`;
      },
    },
  ];
}

/**
 * Full-width blotter. One table. This account's orders come first. An order from
 * another book stays in the table, with that book named in the why cell.
 * Why is why the agent tried the order. Status carries what happened, with the note on the i.
 *
 * @param {string} [logDir]
 * @param {{ records?: object[], window?: object|null }} [scope]
 */
export function renderTransactions(logDir, scope = {}) {
  ensureSeeded(logDir);
  const all = readTransactions(logDir);
  const window = scope.window || null;
  const mine = window ? all.filter((row) => inWindow(row, window)) : all;
  const other = window ? all.filter((row) => !inWindow(row, window)) : [];
  const rows = withDecisionWhy([...mine, ...other].slice(0, KEEP), {
    records: scope.records,
    logDir,
  });
  const shown = rows.slice(0, VISIBLE);
  const rest = rows.slice(VISIBLE);
  const windows = modeWindows(scope.records || []);
  const bookWord = (row) => {
    if (!window || inWindow(row, window)) return null;
    const mode = rowMode(row, windows);
    return mode ? modeOf(mode).short : "before this log";
  };
  const columns = orderColumns(bookWord);
  const summary = todaySummary(mine);
  const empty = window
    ? `No order on this account yet (${modeOf(window.brokerKind).short}).`
    : "No orders sent yet.";
  const more = rest.length
    ? `<details class="tl-more"><summary><span class="shut">Show more</span><span class="open">Show less</span></summary>${renderDataTable({ columns, rows: rest, empty })}</details>`
    : "";

  return `<section class="tx">
    <div class="panel-head">
      <h2>Orders</h2>
      <p data-local-clock data-local-note="${esc(summary)}">Times follow your clock.</p>
    </div>
    ${renderDataTable({ columns, rows: shown, empty })}
    ${more}
  </section>`;
}
