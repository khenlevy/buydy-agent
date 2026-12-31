/**
 * Figures the book can support from filled orders. Realized P&L is zero when nothing was sold.
 * Account performance is not one of them: it comes from the broker (`portfolio.json`).
 */

function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function dayOf(at) {
  return String(at || "").slice(0, 10);
}

/**
 * Filled orders only, oldest first.
 *
 * @param {object[]} [rows]
 */
export function filledOrders(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => String(row?.status || "").toLowerCase() === "filled" && dayOf(row?.at))
    .slice()
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/**
 * Realized P&L from sells of one symbol. Zero when every fill is a buy.
 * The fill price is the order price, so this is only used when a sale exists.
 *
 * @param {object[]} fills
 */
export function realizedPnl(fills) {
  const lots = [];
  let realized = 0;
  let sold = false;
  for (const fill of fills) {
    const qty = finite(fill.qty);
    const price = finite(fill.price);
    if (qty == null || qty <= 0 || price == null || price <= 0) continue;
    const side = String(fill.side || "").toUpperCase();
    if (side === "BUY") {
      lots.push({ qty, price });
      continue;
    }
    if (side !== "SELL") continue;
    sold = true;
    let left = qty;
    while (left > 0 && lots.length) {
      const lot = lots[0];
      const take = Math.min(lot.qty, left);
      realized += (price - lot.price) * take;
      lot.qty -= take;
      left -= take;
      if (lot.qty <= 1e-8) lots.shift();
    }
  }
  return sold ? realized : 0;
}
