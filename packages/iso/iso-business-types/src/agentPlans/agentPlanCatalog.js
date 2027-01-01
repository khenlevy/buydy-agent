/**
 * Buydy Agent paid plans, after the 3 free months. Both plans have the same agent; they differ
 * only in how the price follows the customer's results:
 *
 * - Profit share: a share of new profit each month and nothing in a month without it. The
 *   customer carries no cost in a bad month.
 * - Fixed: a flat monthly price by account size, whatever the results. Cheaper in good years,
 *   and it costs money in a losing month.
 *
 * "New profit" is profit above the best level the account has reached since the agent started,
 * after money added or taken out (a high-water mark), so a customer never pays twice for the same
 * gain or for winning back a loss.
 *
 * Stripe prices for these plans do not exist yet: checkout still uses the single existing price.
 */

/**
 * The plans show to customers once each has its Stripe price. Until then checkout charges the one
 * existing price, so only admins (payment screen) and the owner's own agent page see the plans.
 */
export const AGENT_PLANS_LIVE = false;

export const AGENT_PLAN_IDS = Object.freeze({
  PROFIT_SHARE: 'profit_share',
  FIXED: 'fixed',
});

/** A month whose fee comes to less than this is not charged (card fees would exceed it). */
export const AGENT_PLAN_MIN_CHARGE_USD = 5;

/**
 * Fixed plan: monthly price by the account value at the start of the month. Set near 10 to 12% of
 * a 16% year's profit, below Profit share's 15%, because the customer also pays in losing months.
 * The top band matches Profit share's $300 monthly cap.
 */
export const AGENT_FIXED_PRICE_BANDS = Object.freeze([
  Object.freeze({ upToUsd: 10_000, monthlyUsd: 9 }),
  Object.freeze({ upToUsd: 25_000, monthlyUsd: 25 }),
  Object.freeze({ upToUsd: 50_000, monthlyUsd: 49 }),
  Object.freeze({ upToUsd: 100_000, monthlyUsd: 99 }),
  Object.freeze({ upToUsd: 250_000, monthlyUsd: 199 }),
  Object.freeze({ upToUsd: null, monthlyUsd: 299 }),
]);

export const AGENT_PLANS = Object.freeze([
  Object.freeze({
    id: AGENT_PLAN_IDS.PROFIT_SHARE,
    baseMonthlyUsd: 0,
    profitShare: 0.15,
    monthlyCapUsd: 300,
  }),
  Object.freeze({
    id: AGENT_PLAN_IDS.FIXED,
    baseMonthlyUsd: null,
    profitShare: 0,
    monthlyCapUsd: null,
  }),
]);

export function isAgentPlanId(value) {
  return AGENT_PLANS.some((plan) => plan.id === value);
}

export function agentPlanById(id) {
  return AGENT_PLANS.find((plan) => plan.id === id) || null;
}

/** Fixed plan price for an account value; null when the value is unknown. */
export function fixedMonthlyPriceUsd(accountValueUsd) {
  const value = Number(accountValueUsd);
  if (accountValueUsd == null || !Number.isFinite(value) || value < 0)
    return null;
  const band = AGENT_FIXED_PRICE_BANDS.find(
    (row) => row.upToUsd == null || value <= row.upToUsd,
  );
  return band.monthlyUsd;
}
