function positive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

/**
 * Stop and target from stored inputs. The model's prices are not used.
 * Missing entry, ATR, or the target input returns null.
 *
 * A stock's target is 80% of the DCF fair value. The analyst consensus target no longer caps
 * it (owner decision 2027-01-02): in a replay of 505 past picks a take-profit at analyst-like
 * distances (10% to 40% above entry) cut the six-month result per buy from 15.4% to 10.4-11.6%,
 * while the fair-value target cost 0.7 points and was touched by 2 of 505.
 *
 * @param {{
 *   entryPrice?: number,
 *   atr14?: number,
 *   dcfFairValue?: number,
 *   week52High?: number|null,
 *   etf?: boolean,
 *   thesisTag?: string,
 * }} input
 */
export function clampTradePlan(input = {}) {
  const entry = positive(input.entryPrice);
  const atr = positive(input.atr14);
  if (entry == null || atr == null) return null;
  const distance = clamp(2.5 * atr, 0.08 * entry, 0.18 * entry);
  const stopPrice = round2(entry - distance);
  if (!(stopPrice > 0) || stopPrice >= entry) return null;

  let target = null;
  if (input.etf === true) {
    const high = positive(input.week52High);
    if (high == null) return null;
    target = Math.max(high, entry * 1.15);
  } else {
    const fair = positive(input.dcfFairValue);
    if (fair == null) return null;
    target = 0.8 * fair;
  }
  const targetPrice = round2(target);
  if (!(targetPrice > stopPrice)) return null;
  return {
    stopPrice,
    targetPrice,
    thesisTag:
      typeof input.thesisTag === "string" && input.thesisTag.trim()
        ? input.thesisTag.trim()
        : "atr-clamp",
  };
}

/**
 * Why clampTradePlan would return null. Null means the plan can be built.
 *
 * @param {Parameters<typeof clampTradePlan>[0]} input
 * @returns {string|null}
 */
export function tradePlanGap(input = {}) {
  const entry = positive(input.entryPrice);
  const atr = positive(input.atr14);
  if (entry == null) return "missing_entry";
  if (atr == null) return "missing_atr";
  const distance = clamp(2.5 * atr, 0.08 * entry, 0.18 * entry);
  const stopPrice = round2(entry - distance);
  if (!(stopPrice > 0) || stopPrice >= entry) return "stop_invalid";
  if (input.etf === true) {
    if (positive(input.week52High) == null) return "missing_week52_high";
  } else if (positive(input.dcfFairValue) == null) {
    return "missing_fair_value";
  }
  if (!clampTradePlan(input)) return "target_not_above_stop";
  return null;
}
