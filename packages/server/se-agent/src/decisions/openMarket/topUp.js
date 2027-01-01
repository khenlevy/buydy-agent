import { positionIdentity } from "../bookCheck.js";
import {
  resolvePositionQuantity,
  resolvePositionSymbol,
  resolvePositionValueUsd,
} from "../portfolio/positionReadings.js";
import { symbolExchangeSession } from "../../sessions/exchangeSessions.js";
import { finiteReading } from "../../shared/numbers.js";
import { upperText } from "../../shared/text.js";
import { TRANCHE_HIGH_PCT } from "../trancheSize.js";

/**
 * A holding under half of its normal first-buy size may be filled up to that size, once it is in
 * profit. The December 2026 buys were cut to about $130 each while the normal size is about $400,
 * so half the account stayed in cash. Half a size or more is left alone: a small order loses 1.5
 * to 3% to the broker's minimum fee.
 */
const TOP_UP_BELOW = 0.5;

/**
 * Dollars that fill a holding up to `tranchePct` of equity, or 0 when it is not a top-up: a loss,
 * an unknown profit, value or equity, or a holding already at half its size.
 *
 * @param {object|null} position broker position row
 * @param {{ equityUsd?: number|null, tranchePct?: number|null }} sizing
 */
export function topUpRoomUsd(position, { equityUsd, tranchePct } = {}) {
  const targetUsd = (Number(equityUsd) * Number(tranchePct)) / 100;
  const valueUsd = position ? resolvePositionValueUsd(position) : 0;
  const pnl = finiteReading(position?.unrealizedPnl);
  if (!(targetUsd > 0) || !(valueUsd > 0) || !(resolvePositionQuantity(position) > 0)) return 0;
  if (pnl == null || pnl <= 0) return 0;
  return valueUsd < targetUsd * TOP_UP_BELOW ? targetUsd - valueUsd : 0;
}

/**
 * Holdings to check for a top-up now: in profit, possibly under half their size, and on an open
 * market. Smallest first. The buy itself reads the company again and applies every buy check.
 *
 * @param {object[]} positions broker position rows
 * @param {{ equityUsd?: number|null, now?: Date, workingSymbols?: Iterable<string>, isManaged?: (symbol: string) => boolean }} options
 * @returns {Array<{ symbol: string, row: object, session: object }>}
 */
export function topUpCandidates(positions, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const working = new Set(Array.from(options.workingSymbols || [], upperText));
  const isManaged = options.isManaged || (() => false);
  // The largest size any name may have; the exact one is known after the company is read.
  const sizing = { equityUsd: options.equityUsd, tranchePct: TRANCHE_HIGH_PCT };
  return (positions || [])
    .filter((position) => positionIdentity(position).mapped && topUpRoomUsd(position, sizing) > 0)
    .map((position) => {
      const symbol = resolvePositionSymbol(position);
      const session = symbolExchangeSession(symbol, now);
      const row = { symbol, type: "stock", topUp: true };
      return { symbol, row, session, valueUsd: resolvePositionValueUsd(position) };
    })
    .filter((item) => item.session.known && item.session.isOpen === true)
    .filter((item) => !working.has(item.symbol) && isManaged(item.symbol))
    .sort((a, b) => a.valueUsd - b.valueUsd)
    .map(({ symbol, row, session }) => ({ symbol, row, session }));
}
