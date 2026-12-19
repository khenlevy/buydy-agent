import { exchangeLabel, symbolExchangeSession } from "@buydy/se-agent";
import { esc, money } from "./traceFormat.js";

/** Rows of a book list that carry a symbol. */
function withSymbol(rows) {
  return Array.isArray(rows) ? rows.filter((row) => row?.symbol) : [];
}

/** Newest book a policy row stored on a pass card. */
export function bookFrom(cards) {
  for (const card of cards || []) {
    if (card?.book) return card.book;
  }
  return null;
}

function sessionOf(symbol) {
  try {
    return symbolExchangeSession(symbol);
  } catch {
    return null;
  }
}

function sessionClosedWords(symbol) {
  const session = sessionOf(symbol);
  if (session?.known && session.exchange)
    return `${symbol} is waiting for ${session.exchange} to open.`;
  if (session && session.known === false) return `${symbol} is on an unmapped venue.`;
  return `${symbol} is waiting for its market to open.`;
}

/** One sentence on the buy check of the book, or "". */
export function readinessWords(readiness) {
  const symbol = String(readiness?.symbol || "").toUpperCase();
  if (!symbol) return "";
  if (readiness.status === "pending") return `Buy check pending for ${symbol}.`;
  if (readiness.status === "offered") return `${symbol} already had its buy check.`;
  if (readiness.status !== "session_closed") return "";
  return sessionClosedWords(symbol);
}

function positionsWords(positions) {
  if (!positions.length) return "No position.";
  return (
    positions
      .map((row) => {
        const avg = money(row.avg);
        const buys = Number(row.buys);
        const add = buys > 1 ? ` · buy ${buys}` : "";
        return (avg ? `${row.symbol} ${row.qty} @ ${avg}` : `${row.symbol} ${row.qty}`) + add;
      })
      .join(", ") + "."
  );
}

function ordersWords(orders) {
  if (!orders.length) return "";
  return `Working: ${orders
    .map((row) => {
      const limit = money(row.limit);
      return [row.symbol, row.side, row.qty, limit ? `@ ${limit}` : "", row.status]
        .filter(Boolean)
        .join(" ");
    })
    .join(", ")}.`;
}

function candidatesWords(candidates) {
  if (!candidates.length) return "";
  return `Candidates: ${candidates.map((row) => row.symbol).join(", ")}.`;
}

function salesWords(sales) {
  if (!sales.length) return "";
  return `Sold: ${sales
    .map((row) => {
      const pnl = row.pnl == null || row.pnl === "" ? null : Number(row.pnl);
      const reason = row.reason ? ` ${row.reason}` : "";
      return Number.isFinite(pnl) ? `${row.symbol} ${pnl}${reason}` : `${row.symbol}${reason}`;
    })
    .join(", ")}.`;
}

function placeOf(symbol) {
  const session = sessionOf(symbol);
  if (!session?.known || !session.exchange) return null;
  const place = exchangeLabel(session.exchange);
  return { ...place, isOpen: session.isOpen === true };
}

function nextBuySentence(symbol, readiness) {
  const place = placeOf(symbol);
  const status = readiness?.status;
  if (!place) return "Its exchange is not in the session catalog, so no order can go out.";
  const where = [place.exchange, place.region, place.continent].filter(Boolean).join(" · ");
  if (status === "pending") {
    return `${where}. The buy check has not finished, so nothing is ready to send.`;
  }
  if (status === "offered") {
    return `${where}. The buy check already ran. The next pass can send the order while ${place.exchange} is open.`;
  }
  if (place.isOpen) {
    return `${where}. ${place.exchange} is open, so this is the name a buy can use now.`;
  }
  return `${where}. ${place.exchange} is closed, so the buy waits until that market opens. No order is sent while it is closed.`;
}

/** Exchange, country, continent, and whether that market is open. */
export function marketWords(symbol) {
  const place = placeOf(symbol);
  if (!place) return "Exchange not in the catalog";
  const where = [place.exchange, place.region, place.continent].filter(Boolean).join(" · ");
  return `${where} · ${place.isOpen ? "open" : "closed"}`;
}

/** Empty book: the next buy, then the ranked candidates. */
function flatBook(book, candidates) {
  const readiness = book?.readiness || null;
  const next = String(readiness?.symbol || candidates[0]?.symbol || "").toUpperCase();
  const intro = candidates.length
    ? "No shares are held. The next buy is the best seat whose market is open. The rows below are the comparisons already finished."
    : "No shares are held, and no name has won a seat yet. A buy is chosen only after a comparison is finished.";
  const nextBlock = next
    ? `<p class="flat-next"><span>Next buy</span> ${esc(next)}</p>
    <p class="flat-why">${esc(nextBuySentence(next, readiness))}</p>`
    : "";
  return `<div class="flat">
    <p class="flat-lead">${esc(intro)}</p>
    ${nextBlock}
  </div>`;
}

/** The book paragraph on the board: positions, working orders, candidates, sales, buy check. */
export function bookLine(book) {
  if (!book) return "";
  const positions = withSymbol(book.positions);
  const orders = withSymbol(book.orders);
  const candidates = withSymbol(book.candidates);
  const workingBuy = orders.some((row) => String(row.side || "").toUpperCase() === "BUY");
  if (!positions.length && !workingBuy) return flatBook(book, candidates);
  const bits = [
    positionsWords(positions),
    ordersWords(orders),
    candidatesWords(candidates),
    salesWords(withSymbol(book.sales)),
    readinessWords(book.readiness),
  ].filter(Boolean);
  return `<p class="book">${esc(bits.join(" "))}</p>`;
}

/** The book in trace.txt: positions, candidates, buy check. */
export function bookBrief(book) {
  if (!book) return "book not written yet";
  const positions = withSymbol(book.positions);
  const candidates = withSymbol(book.candidates);
  const lines = [
    positions.length
      ? `positions ${positions.map((row) => `${row.symbol} ${row.qty}`).join(", ")}`
      : "no position",
  ];
  if (candidates.length) {
    lines.push(`candidates ${candidates.map((row) => row.symbol).join(", ")}`);
  }
  const wait = readinessWords(book.readiness);
  if (wait) lines.push(wait);
  return lines.join("\n");
}
