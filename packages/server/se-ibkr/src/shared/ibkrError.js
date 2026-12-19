/**
 * Builds the `Error` shape every se-ibkr guard throws: a message, an `IBKR_*` code and
 * an HTTP-like `statusCode`. Extra fields (e.g. `risk`, `penaltyUntil`) are copied on.
 * A `code` left undefined is not set, so `"code" in err` stays false.
 *
 * @param {string} message
 * @param {string|undefined} code
 * @param {number|undefined} statusCode
 * @param {object} [extra]
 * @returns {Error & { code?: string, statusCode?: number }}
 */
export function ibkrError(message, code, statusCode, extra = null) {
  const err = new Error(message);
  if (code !== undefined) err.code = code;
  if (statusCode !== undefined) err.statusCode = statusCode;
  if (extra) Object.assign(err, extra);
  return err;
}
