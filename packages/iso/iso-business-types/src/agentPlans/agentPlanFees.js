import {
  AGENT_PLANS,
  AGENT_PLAN_IDS,
  AGENT_PLAN_MIN_CHARGE_USD,
  fixedMonthlyPriceUsd,
} from './agentPlanCatalog.js';
import { addMonthsToDay } from './agentResults.js';

const round2 = (n) => Math.round(n * 100) / 100;
const DAY_MS = 24 * 60 * 60 * 1000;
const AVG_MONTH_DAYS = 365.25 / 12;

/**
 * One month's fee. `newProfitUsd` is profit above the high-water mark; `accountValueUsd` is the
 * value at the start of the month (it sets the Fixed price). Profit plans charge nothing below the
 * minimum charge, and never more than their monthly cap.
 *
 * @param {object} plan one of AGENT_PLANS
 * @param {{ newProfitUsd?: number, accountValueUsd?: number|null }} month
 * @returns {number|null} null when the Fixed price has no account value to read
 */
export function agentPlanMonthFeeUsd(
  plan,
  { newProfitUsd = 0, accountValueUsd = null } = {},
) {
  if (plan.id === AGENT_PLAN_IDS.FIXED)
    return fixedMonthlyPriceUsd(accountValueUsd);
  const gain = Math.max(0, Number(newProfitUsd) || 0);
  let fee = plan.baseMonthlyUsd + plan.profitShare * gain;
  if (plan.monthlyCapUsd != null) fee = Math.min(fee, plan.monthlyCapUsd);
  if (fee < AGENT_PLAN_MIN_CHARGE_USD) return 0;
  return round2(fee);
}

/**
 * Fees over a run of months. Each month: new profit is what rose above the best level so far,
 * then the best level moves up. A loss lowers nothing, so winning it back is free.
 *
 * @param {object} plan
 * @param {{ months: Array<{ profitUsd: number, valueUsd: number }>, peakProfitUsd?: number, startValueUsd?: number|null }} path
 * @returns {{ totalUsd: number|null, months: Array<number|null> }}
 */
export function agentPlanFeesForPath(
  plan,
  { months, peakProfitUsd = 0, startValueUsd = null },
) {
  let peak = Number(peakProfitUsd) || 0;
  let valueAtStart = startValueUsd;
  const fees = months.map((month) => {
    const newProfitUsd = Math.max(0, month.profitUsd - peak);
    peak = Math.max(peak, month.profitUsd);
    const fee = agentPlanMonthFeeUsd(plan, {
      newProfitUsd,
      accountValueUsd: valueAtStart,
    });
    valueAtStart = month.valueUsd;
    return fee;
  });
  const totalUsd = fees.some((fee) => fee == null)
    ? null
    : round2(fees.reduce((sum, fee) => sum + fee, 0));
  return { totalUsd, months: fees };
}

/** Whole months the results cover, at least a fraction of one. */
export function resultsMonthSpan(results) {
  const start = Date.parse(`${results.startDay}T00:00:00.000Z`);
  const end = Date.parse(`${results.endDay}T00:00:00.000Z`);
  return Math.max((end - start) / DAY_MS / AVG_MONTH_DAYS, 1 / AVG_MONTH_DAYS);
}

/**
 * The next 12 months if each one returns what the average month of these results did, starting
 * from today's value and best level. It is a projection of the same pace, not a forecast.
 *
 * @param {ReturnType<import('./agentResults.js').agentResultsFromDaily>} results
 */
export function projectYearLikeResults(results) {
  const monthlyRate =
    (1 + results.returnPct / 100) ** (1 / resultsMonthSpan(results)) - 1;
  const months = [];
  for (let i = 1; i <= 12; i += 1) {
    const grown = results.valueUsd * (1 + monthlyRate) ** i;
    months.push({
      valueUsd: round2(grown),
      profitUsd: round2(results.profitUsd + grown - results.valueUsd),
    });
  }
  return { monthlyRate, months };
}

/**
 * Made-up results for trying the plans: a steady return for `months` months on a starting value,
 * with no money added or taken out.
 *
 * @param {{ accountValueUsd: number, yearlyReturnPct: number, months?: number, startDay?: string }} input
 */
export function simulatedAgentResults({
  accountValueUsd,
  yearlyReturnPct,
  months = 3,
  startDay = '2027-01-01',
}) {
  const monthlyRate = (1 + yearlyReturnPct / 100) ** (1 / 12) - 1;
  const rows = [];
  for (let i = 1; i <= months; i += 1) {
    const valueUsd = accountValueUsd * (1 + monthlyRate) ** i;
    rows.push({
      endDay: addMonthsToDay(startDay, i),
      valueUsd: round2(valueUsd),
      profitUsd: round2(valueUsd - accountValueUsd),
    });
  }
  const last = rows.at(-1);
  return {
    startDay,
    endDay: last.endDay,
    days: null,
    startValueUsd: round2(accountValueUsd),
    valueUsd: last.valueUsd,
    moneyAddedUsd: 0,
    profitUsd: last.profitUsd,
    returnPct: round2(((1 + monthlyRate) ** months - 1) * 100),
    peakProfitUsd: Math.max(0, ...rows.map((row) => row.profitUsd)),
    monthly: rows,
    simulated: true,
  };
}

/**
 * What each plan would cost this customer, and the one to suggest.
 *
 * - `freeMonthsUsd`: what the free months would have cost on that plan.
 * - `yearUsd`: 12 more months at the same pace.
 * - `losingMonthUsd`: a month without new profit.
 *
 * Suggested: Profit share without results or without profit so far (no fee until the account
 * makes money). Otherwise the plan with the lowest `weighedYearUsd`, the earlier plan on a tie:
 * a year at the same pace and a year without new profit count equally, so a plan that is cheap
 * only when things go well does not win on good free months alone.
 *
 * @param {ReturnType<import('./agentResults.js').agentResultsFromDaily>|null} results
 */
export function agentPlanOffer(results) {
  const valueUsd = results?.valueUsd ?? null;
  const year = results ? projectYearLikeResults(results) : null;
  const plans = AGENT_PLANS.map((plan) => ({
    id: plan.id,
    baseMonthlyUsd: plan.baseMonthlyUsd,
    profitSharePct: Math.round(plan.profitShare * 100),
    monthlyCapUsd: plan.monthlyCapUsd,
    fixedMonthlyUsd:
      plan.id === AGENT_PLAN_IDS.FIXED ? fixedMonthlyPriceUsd(valueUsd) : null,
    freeMonthsUsd: results
      ? agentPlanFeesForPath(plan, {
          months: results.monthly,
          peakProfitUsd: 0,
          startValueUsd: results.startValueUsd,
        }).totalUsd
      : null,
    yearUsd: year
      ? agentPlanFeesForPath(plan, {
          months: year.months,
          peakProfitUsd: results.peakProfitUsd,
          startValueUsd: valueUsd,
        }).totalUsd
      : null,
    losingMonthUsd: agentPlanMonthFeeUsd(plan, {
      newProfitUsd: 0,
      accountValueUsd: valueUsd,
    }),
  })).map((plan) => ({
    ...plan,
    weighedYearUsd:
      plan.yearUsd == null || plan.losingMonthUsd == null
        ? null
        : round2((plan.yearUsd + plan.losingMonthUsd * 12) / 2),
  }));
  let recommendedId = AGENT_PLAN_IDS.PROFIT_SHARE;
  let reason = 'no_results';
  if (results && !(results.profitUsd > 0)) reason = 'no_profit_yet';
  else if (results) {
    reason = 'lowest_cost';
    let best = null;
    for (const plan of plans) {
      if (plan.weighedYearUsd == null) continue;
      if (!best || plan.weighedYearUsd < best.weighedYearUsd) best = plan;
    }
    if (best) recommendedId = best.id;
  }
  return { accountValueUsd: valueUsd, plans, recommendedId, reason };
}
