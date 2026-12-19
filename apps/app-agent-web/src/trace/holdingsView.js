import { renderDataTable } from "@buydy/cl-table/render";
import { filledOrders, holdingRow, realizedPnl } from "@buydy/se-agent";

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function money(value) {
  const n = finite(value);
  if (n == null) return "—";
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function shares(value) {
  const n = finite(value);
  if (n == null) return "—";
  return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function pct(value) {
  const n = finite(value);
  if (n == null) return "—";
  return `${(n * 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function signed(text, value) {
  const n = finite(value);
  if (n == null || n === 0) return esc(text);
  const tone = n > 0 ? "up" : "down";
  return `<span class="${tone}">${esc(text)}</span>`;
}

function columns() {
  return [
    { label: "Instrument", className: "sym", html: (row) => esc(row.instrument) },
    { label: "Market value", html: (row) => esc(money(row.marketValue)) },
    { label: "Position", html: (row) => esc(shares(row.position)) },
    { label: "Change %", html: (row) => signed(pct(row.changePct), row.changePct) },
    { label: "Daily P&L", html: (row) => signed(money(row.dailyPnl), row.dailyPnl) },
    {
      label: "Unrealized P&L %",
      html: (row) => signed(pct(row.unrealizedPnlPct), row.unrealizedPnlPct),
    },
    { label: "Unrealized P&L", html: (row) => signed(money(row.unrealizedPnl), row.unrealizedPnl) },
    { label: "Realized P&L", html: (row) => signed(money(row.realizedPnl), row.realizedPnl) },
    { label: "Cost basis", html: (row) => esc(money(row.costBasis)) },
    { label: "Avg price", html: (row) => esc(money(row.avgPrice)) },
    { label: "Last", html: (row) => esc(money(row.last)) },
    { label: "Dividend yield %", html: (row) => esc(pct(row.dividendYieldPct)) },
    { label: "Dividend since", html: (row) => esc(row.dividendSince || "—") },
    { label: "Dividend amount", html: (row) => esc(money(row.dividendAmount)) },
    { label: "% of net liq", html: (row) => esc(pct(row.netLiqPct)) },
  ];
}

export function holdingsStyles() {
  return `
    section.holdings { border: 1px solid #263140; border-left: 2px solid #5FA0FF; border-radius: 14px; background: #121820; padding: 14px; overflow-x: auto; }
    section.holdings h2 { margin: 0 0 10px; }
    section.holdings table { width: max-content; min-width: 100%; border-collapse: collapse; }
    section.holdings th, section.holdings td { white-space: nowrap; font-variant-numeric: tabular-nums; }
    section.holdings .up { color: #7dcea0; }
    section.holdings .down { color: #ffd0b0; }
  `;
}

/**
 * Holdings table. Cost and average come from the book. Realized P&L comes from filled orders.
 *
 * @param {{ positions?: object[], account?: { netLiquidationUsd?: number }|null }|null} book
 * @param {object[]} [transactions]
 */
export function renderHoldings(book, transactions = []) {
  const net = book?.account?.netLiquidationUsd;
  const bySymbol = new Map();
  for (const fill of filledOrders(transactions)) {
    const symbol = String(fill.symbol || "").toUpperCase();
    if (!bySymbol.has(symbol)) bySymbol.set(symbol, []);
    bySymbol.get(symbol).push(fill);
  }
  const rows = (book?.positions || [])
    .map((row) => {
      const base = holdingRow(row, net);
      const mine = bySymbol.get(base.instrument) || [];
      return mine.length ? { ...base, realizedPnl: realizedPnl(mine) } : base;
    })
    .filter((row) => row.instrument)
    .sort(
      (a, b) =>
        (b.marketValue ?? -1) - (a.marketValue ?? -1) || a.instrument.localeCompare(b.instrument)
    );
  return `<section class="holdings">
      <h2>Your holdings</h2>
      ${renderDataTable({ columns: columns(), rows, empty: "No holdings." })}
    </section>`;
}
