import { renderDataTable } from "@buydy/cl-table/render";
import { transactionPhrase, withConfirmedFills } from "@buydy/se-agent";
import { renderViewBar } from "../viewBar.js";
import { esc, finite, money, shares } from "./portfolioFormat.js";
import { localStamp } from "./traceFormat.js";

/** Rows the page carries. The file keeps more. */
const ROWS_ON_PAGE = 1000;
const STATUS = Object.freeze({
  filled: "Filled",
  working: "Working",
  cancelled: "Cancelled",
  refused: "Not placed",
});

const isSell = (row) => String(row.side || "").toUpperCase() === "SELL";
const statusOf = (row) => (STATUS[row.status] ? row.status : "working");

/**
 * This account's orders, newest first, with the broker's own fill where the book proves it.
 *
 * @param {object[]} transactions
 * @param {object|null} book
 */
export function orderRows(transactions, book) {
  const account = book?.source?.accountId;
  const mine = transactions.filter(
    (row) => !account || !row.accountId || row.accountId === account
  );
  return withConfirmedFills(mine, {
    positions: book?.positions,
    openOrders: book?.orders,
  })
    .slice()
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
}

function sharesCell(row) {
  if (row.filledQty == null) return esc(shares(row.qty));
  const asked = Number(row.qty) > row.filledQty ? ` <small>of ${esc(shares(row.qty))}</small>` : "";
  return `${esc(shares(row.filledQty))}${asked}`;
}

function priceCell(row) {
  if (row.filledPrice != null) return esc(money(row.filledPrice));
  return finite(row.price) == null ? "—" : `${esc(money(row.price))} <small>limit</small>`;
}

function valueCell(row) {
  const qty = finite(row.filledQty ?? row.qty);
  const price = finite(row.filledPrice ?? row.price);
  return qty == null || price == null ? "—" : esc(money(qty * price));
}

function statusCell(row) {
  const status = statusOf(row);
  const why = status === "refused" ? ` <small>${esc(transactionPhrase(row.reason))}</small>` : "";
  return `<span class="pill ${status}">${STATUS[status]}</span>${why}`;
}

const COLUMNS = [
  { label: "Date", html: (row) => esc(localStamp(row.at, "d")) },
  {
    label: "Side",
    html: (row) =>
      `<span class="pill ${isSell(row) ? "sell" : "buy"}">${isSell(row) ? "Sell" : "Buy"}</span>`,
  },
  { label: "Symbol", className: "sym", html: (row) => esc(row.symbol) },
  { label: "Shares", html: sharesCell },
  { label: "Price", html: priceCell },
  { label: "Value", html: valueCell },
  { label: "Status", html: statusCell },
];

/** @param {object[]} rows from `orderRows` */
export function renderOrders(rows) {
  const placed = rows.filter((row) => statusOf(row) !== "refused");
  const refused = rows.filter((row) => statusOf(row) === "refused");
  const buys = placed.filter((row) => !isSell(row)).length;
  const shown = [...placed.slice(0, ROWS_ON_PAGE), ...refused.slice(0, ROWS_ON_PAGE)];
  const bar = renderViewBar(
    [
      { id: "placed", label: `All orders ${placed.length}` },
      { id: "buy", label: `Buys ${buys}` },
      { id: "sell", label: `Sells ${placed.length - buys}` },
      { id: "refused", label: `Not placed ${refused.length}` },
    ],
    "placed",
    "orders"
  );
  const table = renderDataTable({
    columns: COLUMNS,
    rows: shown,
    empty: "No orders yet.",
    rowClass: (row) =>
      `order ${isSell(row) ? "sell" : "buy"} ${statusOf(row) === "refused" ? "refused" : "placed"}`,
  });
  return `<div class="orders-bar">${bar}</div>
      <div class="scroll-x">${table}</div>
      <div class="pager" data-pager>
        <button type="button" class="view-btn" data-page="-1">Previous</button>
        <span data-page-label></span>
        <button type="button" class="view-btn" data-page="1">Next</button>
      </div>`;
}
