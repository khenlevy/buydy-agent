import { ibkrError } from "../shared/ibkrError.js";

/**
 * IBKR answers "No trading permissions" as HTTP 500 on `/orders/whatif`.
 * That is a permanent venue block, so it uses the what-if rejection code
 * and the name is dropped from the board. A 503 stays a plain HTTP error.
 *
 * @param {Error & { statusCode?: number, code?: string }} error
 * @param {string} [symbol]
 * @returns {Error}
 */
export function asWhatIfPermissionError(error, symbol = "") {
  const message = String(error?.message || "");
  if (!/no trading permission/i.test(message)) return error;
  return ibkrError(
    `IBKR order preflight rejected (${symbol || "order"}): ${message}`,
    "IBKR_WHATIF_REJECTED",
    error?.statusCode || 500
  );
}

/**
 * Throws when a `/orders/whatif` body carries an `error` (IBKR refused the preview).
 *
 * @param {unknown} whatIf
 * @param {string} symbolLabel
 */
export function assertWhatIfEligibleForOrder(whatIf, symbolLabel) {
  if (!whatIf || typeof whatIf !== "object") return;
  if (whatIf.error) {
    throw ibkrError(
      `IBKR order preflight rejected (${symbolLabel}): ${whatIf.error}`,
      "IBKR_WHATIF_REJECTED",
      400
    );
  }
}
