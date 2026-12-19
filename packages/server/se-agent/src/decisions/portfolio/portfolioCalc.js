/**
 * Figures the book can support from filled orders and the account value.
 * A missing later price stays null. Realized P&L is zero when nothing was sold.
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

/**
 * One point per day we bought. Earlier days are marked at cost (no gain).
 * The latest day is marked at account value minus cash, which is what the holdings are worth.
 *
 * @param {{ positions?: object[], fills?: object[], nav?: number|null, cash?: number|null }} input
 */
export function dailyBook(input) {
  const positions = Array.isArray(input?.positions) ? input.positions : [];
  const avgOf = new Map(
    positions.map((row) => [String(row.symbol || "").toUpperCase(), finite(row.avg)])
  );
  const spent = new Map();
  for (const fill of filledOrders(input?.fills)) {
    if (String(fill.side || "").toUpperCase() !== "BUY") continue;
    const symbol = String(fill.symbol || "").toUpperCase();
    const avg = avgOf.get(symbol);
    const qty = finite(fill.qty);
    if (avg == null || avg <= 0 || qty == null || qty <= 0) continue;
    const day = dayOf(fill.at);
    spent.set(day, (spent.get(day) || 0) + avg * qty);
  }
  const days = [...spent.keys()].sort();
  let cost = 0;
  const points = days.map((day) => {
    cost += spent.get(day);
    return { at: `${day}T18:00:00.000Z`, cost, change: 0, value: cost };
  });
  const nav = finite(input?.nav);
  const cash = finite(input?.cash);
  const market = nav != null && cash != null ? nav - cash : null;
  const change = market != null && cost > 0 ? (market - cost) / cost : null;
  if (points.length && market != null && change != null) {
    const last = points[points.length - 1];
    last.value = market;
    last.change = change;
  }
  return { points, cost, market, change };
}
