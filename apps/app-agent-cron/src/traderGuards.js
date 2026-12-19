import { closeDecision, DEFAULT_CLOSE_GUARD_MINUTES, decideCloseGuard } from "@buydy/se-agent";

/**
 * @param {{ readyForBot?: boolean, tickleStatus?: number, competing?: boolean, apiProbe?: { tickleStatus?: number } }|null} status
 */
export function sessionAlive(status) {
  const tickle = Number(status?.apiProbe?.tickleStatus ?? status?.tickleStatus);
  return (
    status?.readyForBot === true && status?.competing !== true && tickle !== 401 && tickle !== 403
  );
}

/**
 * @param {number|null} minutesRemaining
 * @param {number} [threshold]
 */
export function readAllowed(minutesRemaining, threshold = DEFAULT_CLOSE_GUARD_MINUTES) {
  return decideCloseGuard(minutesRemaining, threshold).action === "proceed";
}

/**
 * @param {number|null} minutesRemaining
 * @param {number} [threshold]
 */
export function buyRefusedForClose(minutesRemaining, threshold = DEFAULT_CLOSE_GUARD_MINUTES) {
  return decideCloseGuard(minutesRemaining, threshold).action === "closed";
}

/**
 * Same close guard, starting from a symbol instead of a raw minute count.
 *
 * @param {string} symbol
 * @param {Date} [at]
 * @param {number} [threshold]
 */
export function marketReadAllowed(
  symbol,
  at = new Date(),
  threshold = DEFAULT_CLOSE_GUARD_MINUTES
) {
  return closeDecision(symbol, at, threshold).action === "proceed";
}
