/**
 * Round a buy down to the venue's board lot. The lot comes only from the broker
 * (`broker.getContractLot`: IBKR contract rules per conid, Bybit instrument info); the agent
 * keeps no table of its own. No lot from the broker means a refusal, never a guess.
 */

/**
 * One board lot (or one share) costs more than the seat. Missing price, lot, or
 * seat does not count as a breach.
 *
 * @param {{ priceUsd?: number, lotShares?: number, seatUsd?: number }} input
 */
export function minimumOrderExceedsSeat({ priceUsd, lotShares = 1, seatUsd } = {}) {
  const price = Number(priceUsd);
  const shares = Number(lotShares);
  const seat = Number(seatUsd);
  if (!(price > 0) || !(shares > 0) || !(seat > 0)) return false;
  return price * shares > seat;
}

const decimals = (n) => {
  const s = String(n);
  return s.includes(".") ? s.split(".")[1].length : 0;
};

/**
 * @param {{ getContractLot?: Function }|null} broker
 * @param {string} symbol
 * @param {number} rawShares
 * @param {{ isin?: string, currency?: string }} [extras]
 * @returns {Promise<{ lotSize: number|null, minSize: number|null, quantity: number, reason: string|null, source: string|null, cause?: string, match?: object }>}
 */
export async function floorToBrokerLot(broker, symbol, rawShares, extras = {}) {
  const lot =
    typeof broker?.getContractLot === "function"
      ? await broker.getContractLot(symbol, extras)
      : null;
  const lotSize = Number(lot?.lotSize);
  if (!Number.isFinite(lotSize) || lotSize <= 0) {
    return {
      lotSize: null,
      minSize: null,
      quantity: 0,
      reason: "lot_size_unknown",
      source: null,
      ...(lot?.reason ? { cause: lot.reason } : {}),
      ...(lot?.match ? { match: lot.match } : {}),
    };
  }
  const minSize = Math.max(lotSize, Number(lot.minSize) || 0);
  const raw = Number(rawShares);
  const steps = Number.isFinite(raw) && raw > 0 ? Math.floor(raw / lotSize + 1e-9) : 0;
  const quantity = Number((steps * lotSize).toFixed(decimals(lotSize)));
  if (quantity <= 0 || quantity < minSize) {
    return {
      lotSize,
      minSize,
      quantity: 0,
      reason: "EXCEEDS_LOT_BUDGET",
      source: lot.source || null,
    };
  }
  return { lotSize, minSize, quantity, reason: null, source: lot.source || null };
}
