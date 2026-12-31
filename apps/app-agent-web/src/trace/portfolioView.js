import { readPortfolio, readTransactions } from "../traderFiles.js";
import { holdingRows, renderHoldings } from "./holdingsView.js";
import { orderRows, renderOrders } from "./ordersView.js";
import { performancePoints, renderPerformance } from "./performanceView.js";
import { esc, fullSum, money, pct, signed } from "./portfolioFormat.js";

export function portfolioStyles() {
  return `
    .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin: 0 0 12px; }
    .tile { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 12px 14px; }
    .tile p { margin: 0; color: #8b98aa; font-size: 12px; }
    .tile b { display: block; margin: 2px 0; font-size: 22px; font-weight: 650; letter-spacing: -0.02em; }
    [data-panel="portfolio"] .up { color: #7dcea0; }
    [data-panel="portfolio"] .down { color: #ffd0b0; }
    details.fold { border: 1px solid #263140; border-radius: 14px; background: #121820; margin: 0 0 12px; }
    details.fold > summary { display: flex; align-items: center; gap: 10px; padding: 14px; cursor: pointer; list-style: none; }
    details.fold > summary::-webkit-details-marker { display: none; }
    details.fold > summary::before { content: ''; width: 7px; height: 7px; border: solid #8b98aa; border-width: 0 2px 2px 0; transform: rotate(-45deg); }
    details.fold[open] > summary::before { transform: rotate(45deg); }
    details.fold > summary:hover h2 { color: #fff; }
    details.fold > summary span { margin-left: auto; color: #8b98aa; font-size: 12px; }
    .fold-body { padding: 0 14px 14px; }
    .scroll-x { overflow-x: auto; }
    .scroll-x table { width: max-content; min-width: 100%; }
    .scroll-x th, .scroll-x td { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .scroll-x small { color: #8b98aa; font-size: 12px; }
    .perf-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
    .perf-now { margin: 10px 0 0; font-size: 28px; font-weight: 650; letter-spacing: -0.02em; }
    .perf-since { margin: 0 0 8px; color: #8b98aa; font-size: 12px; }
    .perf-chart { position: relative; height: 260px; outline-offset: 4px; }
    .perf-chart svg { display: block; }
    .perf-chart text { fill: #8b98aa; font-size: 11px; font-family: inherit; }
    .perf-chart text.perf-day { fill: #c5d0de; font-size: 10px; }
    .perf-tip { position: absolute; top: 0; padding: 6px 10px; border: 1px solid #2a3646; border-radius: 8px; background: #182230; color: #c5d0de; font-size: 12px; white-space: nowrap; pointer-events: none; }
    .perf-tip b { display: block; color: #fff; font-size: 14px; }
    .orders-bar { margin: 0 0 10px; overflow-x: auto; }
    .orders-bar .view-btn { white-space: nowrap; }
    .pill { display: inline-block; padding: 1px 8px; border-radius: 99px; font-size: 12px; background: #1c2633; color: #8b98aa; }
    .pill.buy, .pill.filled { color: #b7ebc8; background: #173226; }
    .pill.sell { color: #ffd0b0; background: #3a241c; }
    .pill.working { color: #e6c07b; background: #2a2416; }
    tr.order td:first-child { border-left: 3px solid #7dcea0; }
    tr.order.sell td:first-child { border-left-color: #ffb088; }
    tr.order.refused td:first-child { border-left-color: #2a3646; }
    .pager { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 10px; color: #8b98aa; font-size: 13px; }
    .pager[hidden] { display: none; }
    .pager button:disabled { opacity: 0.35; cursor: default; }
  `;
}

function tile(label, value, note = "") {
  return `<div class="tile"><p>${esc(label)}</p><b>${value}</b><p>${note}</p></div>`;
}

/** "+1.23 (+0.45%)", colored by sign; either part may be missing. */
function moneyAndPct(usd, ratio) {
  if (usd == null) return "—";
  const pctPart = ratio == null ? "" : ` (${ratio > 0 ? "+" : ""}${pct(ratio)})`;
  return signed(`${money(usd)}${pctPart}`, usd);
}

function finiteOr(...values) {
  for (const value of values) {
    if (value != null && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

/**
 * Totals as IBKR's dashboard shows them: the refresh loop's account read (every 5 minutes) wins
 * over the trading cycle's book. Today is IBKR's own day P&L for the whole account.
 */
function tiles(book, rows, points, account) {
  const value = finiteOr(account?.netLiquidationUsd, book?.account?.netLiquidationUsd);
  const cash = finiteOr(account?.cash, book?.account?.cash);
  const open = finiteOr(account?.unrealizedPnl, fullSum(rows, "unrealizedPnl"));
  const cost = fullSum(rows, "costBasis");
  const realized = finiteOr(account?.realizedPnl);
  const today = finiteOr(account?.dailyPnl, fullSum(rows, "dailyPnl"));
  const last = points.at(-1);
  const gain = last ? last.nav - last.invested : null;
  const cashShare = value > 0 && cash != null ? cash / value : null;
  const todayBase = value != null && today != null ? value - today : null;
  return `<div class="tiles">
      ${tile("Account value", esc(money(value)), last ? `${moneyAndPct(gain, gain / last.invested)} on ${esc(money(last.invested))} put in` : "USD")}
      ${tile("Today", moneyAndPct(today, todayBase > 0 ? today / todayBase : null), account?.dailyPnl != null ? "Whole account, from IBKR" : "Open positions")}
      ${tile("Unrealized P&L", moneyAndPct(open, open != null && cost ? open / cost : null), "Open positions, on cost")}
      ${tile("Realized P&L", moneyAndPct(realized, null), "Closed today, from IBKR")}
      ${tile("Cash", esc(money(cash)), cashShare == null ? "USD" : `${esc(pct(cashShare))} of the account`)}
    </div>`;
}

function fold(id, title, note, body) {
  return `<details class="fold" data-fold="${id}" open>
      <summary><h2>${esc(title)}</h2><span>${esc(note)}</span></summary>
      <div class="fold-body">${body}</div>
    </details>`;
}

/**
 * The portfolio tab: totals, performance, holdings and orders. Each section folds.
 *
 * @param {string} logDir
 * @param {object|null} book
 */
export function renderPortfolio(logDir, book) {
  const stored = readPortfolio(logDir);
  const account = book?.source?.accountId;
  const portfolio = !account || stored.accountId === account ? stored : {};
  const transactions = readTransactions(logDir);
  const holdings = holdingRows(book, transactions, portfolio);
  const orders = orderRows(transactions, book);
  const totals = portfolio.account || null;
  const points = performancePoints(
    portfolio,
    finiteOr(totals?.netLiquidationUsd, book?.account?.netLiquidationUsd)
  );
  return `${tiles(book, holdings, points, totals)}
    ${fold("performance", "Performance", "", renderPerformance(points))}
    ${fold("holdings", "Your holdings", `${holdings.length} positions, in USD`, renderHoldings(holdings))}
    ${fold("orders", "Orders", "In USD, newest first", renderOrders(orders))}`;
}
