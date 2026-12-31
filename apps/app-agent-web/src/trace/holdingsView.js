import { renderDataTable } from "@buydy/cl-table/render";
import { filledOrders, holdingRow, realizedPnl } from "@buydy/se-agent";
import { esc, money, pct, shares, signed } from "./portfolioFormat.js";

function columns() {
  return [
    {
      label: "Instrument",
      className: "sym",
      html: (row) => esc(row.instrument),
    },
    { label: "Market value", html: (row) => esc(money(row.marketValue)) },
    { label: "Position", html: (row) => esc(shares(row.position)) },
    {
      label: "Change %",
      html: (row) => signed(pct(row.changePct), row.changePct),
    },
    {
      label: "Daily P&L",
      html: (row) => signed(money(row.dailyPnl), row.dailyPnl),
    },
    {
      label: "Unrealized P&L %",
      html: (row) => signed(pct(row.unrealizedPnlPct), row.unrealizedPnlPct),
    },
    {
      label: "Unrealized P&L",
      html: (row) => signed(money(row.unrealizedPnl), row.unrealizedPnl),
    },
    {
      label: "Realized P&L",
      html: (row) => signed(money(row.realizedPnl), row.realizedPnl),
    },
    { label: "Cost basis", html: (row) => esc(money(row.costBasis)) },
    { label: "Avg price", html: (row) => esc(money(row.avgPrice)) },
    { label: "Last", html: (row) => esc(money(row.last)) },
    {
      label: "Dividend yield %",
      html: (row) => esc(pct(row.dividendYieldPct)),
    },
    { label: "Last ex-dividend", html: (row) => esc(row.lastExDate || "—") },
    {
      label: "Dividends, 12 months",
      html: (row) => esc(money(row.dividendAmount)),
    },
    { label: "% of net liq", html: (row) => esc(pct(row.netLiqPct)) },
  ];
}

/**
 * One row per held name. Cost and average come from the book, realized P&L from filled orders,
 * the day's change and dividends from the broker (`portfolio.json`).
 *
 * @param {{ positions?: object[], account?: { netLiquidationUsd?: number }|null }|null} book
 * @param {object[]} transactions
 * @param {{ holdings?: object|null, dividends?: object|null }} portfolio
 */
export function holdingRows(book, transactions, portfolio) {
  const net = book?.account?.netLiquidationUsd;
  const bySymbol = new Map();
  for (const fill of filledOrders(transactions)) {
    const symbol = String(fill.symbol || "").toUpperCase();
    if (!bySymbol.has(symbol)) bySymbol.set(symbol, []);
    bySymbol.get(symbol).push(fill);
  }
  return (book?.positions || [])
    .map((row) => {
      const symbol = String(row.symbol || "").toUpperCase();
      const base = holdingRow({ ...row, ...portfolio?.holdings?.bySymbol?.[symbol] }, net);
      const mine = bySymbol.get(symbol) || [];
      return {
        ...base,
        lastExDate: portfolio?.dividends?.bySymbol?.[symbol]?.lastExDate || null,
        ...(mine.length ? { realizedPnl: realizedPnl(mine) } : {}),
      };
    })
    .filter((row) => row.instrument)
    .sort(
      (a, b) =>
        (b.marketValue ?? -1) - (a.marketValue ?? -1) || a.instrument.localeCompare(b.instrument)
    );
}

export function renderHoldings(rows) {
  return `<div class="scroll-x">${renderDataTable({ columns: columns(), rows, empty: "No holdings." })}</div>`;
}
