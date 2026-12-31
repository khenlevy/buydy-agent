/**
 * Convert a local-currency amount into USD.
 * A rate of 1 is a real par quote, such as the euro at par. Only a missing, non-positive,
 * or absurd rate is rejected. USD is returned unchanged.
 *
 * @param {number} amount Local-currency amount
 * @param {string} [currency]
 * @param {number|null} [fxToUsd] USD per 1 unit of `currency`
 * @returns {number|null}
 */
export function localAmountToUsd(amount, currency, fxToUsd) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return null;
  return signedLocalAmountToUsd(n, currency, fxToUsd);
}

/**
 * The same conversion for a figure that can be zero or a loss, such as P&L.
 * A missing amount stays null: it is not a zero.
 *
 * @param {number|null|undefined} amount
 * @param {string} [currency]
 * @param {number|null} [fxToUsd] USD per 1 unit of `currency`
 * @returns {number|null}
 */
export function signedLocalAmountToUsd(amount, currency, fxToUsd) {
  if (amount == null || amount === "") return null;
  const n = Number(amount);
  if (!Number.isFinite(n)) return null;
  const curr = String(currency || "USD")
    .trim()
    .toUpperCase();
  if (!curr || curr === "USD") return n;
  const fx = Number(fxToUsd);
  if (!Number.isFinite(fx) || fx <= 0 || fx > 20) return null;
  return n * fx;
}

/**
 * FX implied by IBKR base (account) value / local value.
 * A near-par rate is kept. Null only when the two figures are the same number,
 * which means the base field was copied and not converted, or the ratio is absurd.
 *
 * @param {number} localAmount
 * @param {number} baseAmount
 * @returns {number|null}
 */
export function fxFromBaseAndLocal(localAmount, baseAmount) {
  const local = Number(localAmount);
  const base = Number(baseAmount);
  if (!Number.isFinite(local) || local <= 0 || !Number.isFinite(base) || base <= 0) return null;
  const rate = base / local;
  if (!Number.isFinite(rate) || rate <= 0 || rate > 20) return null;
  if (Math.abs(rate - 1) < 1e-6) return null;
  return rate;
}
