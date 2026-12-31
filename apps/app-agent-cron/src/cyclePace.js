export const BURST_CYCLE_DELAY_MS = 250;
export const IDLE_CYCLE_DELAY_MS = 5_000;
/** Nothing left to research: wait for new readings, but keep checking stops on the holdings. */
export const EXHAUSTED_CYCLE_DELAY_MS = 120_000;
const DAILY_BUY_CAP = 12;
/** Used when the pass has no budget to read the cap from. */
const DEFAULT_DEPLOYED_CAP_PCT = 86.25;

/**
 * Gap before the next research turn.
 * 250ms only while a stock exchange is open, a case is still open, and that
 * exchange still has its daily buy. A full slot, the 12-buy day, or a book at its
 * deployed cap waits the usual 5 seconds. A pass that ran out of candidates waits two minutes.
 *
 * @param {{
 *   queueExhausted?: boolean,
 *   marketOpen?: boolean,
 *   caseOpen?: boolean,
 *   caseExchange?: string|null,
 *   filledExchanges?: Set<string>|string[],
 *   buysToday?: number,
 *   deployedPct?: number|null,
 *   maxDeployedPct?: number|null,
 * }} input
 */
export function nextCycleDelayMs(input = {}) {
  if (input.queueExhausted && !input.caseOpen) return EXHAUSTED_CYCLE_DELAY_MS;
  if (!input.marketOpen || !input.caseOpen) return IDLE_CYCLE_DELAY_MS;
  if (Number(input.buysToday) >= DAILY_BUY_CAP) return IDLE_CYCLE_DELAY_MS;
  if (Number(input.deployedPct) >= (Number(input.maxDeployedPct) || DEFAULT_DEPLOYED_CAP_PCT))
    return IDLE_CYCLE_DELAY_MS;
  const filled =
    input.filledExchanges instanceof Set
      ? input.filledExchanges
      : new Set((input.filledExchanges || []).map((item) => String(item || "").toUpperCase()));
  const exchange = String(input.caseExchange || "").toUpperCase();
  if (exchange && filled.has(exchange)) return IDLE_CYCLE_DELAY_MS;
  return BURST_CYCLE_DELAY_MS;
}
