/**
 * One paid month's bill for Buydy Agent, from the customer's IBKR daily series. The stocks API
 * adds it to the Stripe invoice that closes the month; the payment screen can show the same
 * figures. Pure: no clock, no database.
 *
 * - Pay from profit: 15% of the profit that rose above the best level so far (the high-water
 *   mark), capped at $300, nothing below $5. The first paid month's best level is the best profit
 *   reached during the free months, so gains made while free are never charged.
 * - Fixed price: the band of the account value at the start of the month.
 *
 * Without a reading near the month's end (or, for Fixed, its start) the bill is not computed:
 * `feeUsd` is null with reason `results_missing`, and nothing is charged. The gain is not lost:
 * the next month's new profit is measured from the same best level.
 */
import {
  AGENT_PLAN_IDS,
  AGENT_PLAN_MIN_CHARGE_USD,
  agentPlanById,
} from './agentPlanCatalog.js';
import { agentPlanMonthFeeUsd } from './agentPlanFees.js';
import { agentResultsFromDaily, cleanAgentDaily } from './agentResults.js';

/** A month's end reading may be this many days early (weekends and market holidays). */
export const AGENT_BILL_END_READING_DAYS = 5;
/** A Fixed month's start reading may be this many days before the start. */
export const AGENT_BILL_START_READING_DAYS = 7;

/** Why a bill is what it is. Stored on the billing ledger and in logs. */
export const AGENT_BILL_REASONS = Object.freeze({
  CHARGED: 'charged',
  NO_NEW_PROFIT: 'no_new_profit',
  BELOW_MINIMUM: 'below_minimum',
  RESULTS_MISSING: 'results_missing',
  UNKNOWN_PLAN: 'unknown_plan',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const round2 = (n) => Math.round(n * 100) / 100;

function daysBetween(a, b) {
  return (
    (Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) /
    DAY_MS
  );
}

/**
 * @param {object} input
 * @param {string} input.planId one of AGENT_PLAN_IDS
 * @param {unknown} input.daily IBKR daily rows `{ date, nav, growth }`
 * @param {string|null} input.accessStartDay first day that counts (the agent's first connection)
 * @param {string} input.periodStartDay `YYYY-MM-DD`, the paid month's first day
 * @param {string} input.periodEndDay `YYYY-MM-DD`, the paid month's last day
 * @param {number|null} [input.peakProfitUsd] best level after the last billed month; null for the
 *   first paid month, which starts from the best level reached before it
 */
export function agentPeriodBill({
  planId,
  daily,
  accessStartDay,
  periodStartDay,
  periodEndDay,
  peakProfitUsd = null,
}) {
  const plan = agentPlanById(planId);
  const base = {
    planId,
    periodStartDay,
    periodEndDay,
    feeUsd: null,
    newProfitUsd: null,
    profitAtEndUsd: null,
    valueAtStartUsd: null,
    endReadingDay: null,
    peakProfitBeforeUsd: peakProfitUsd,
    peakProfitAfterUsd: peakProfitUsd,
  };
  if (!plan) return { ...base, reason: AGENT_BILL_REASONS.UNKNOWN_PLAN };
  const rows = cleanAgentDaily(daily);
  const options = { startDay: accessStartDay || null };
  const before = agentResultsFromDaily(
    rows.filter((row) => row.date <= periodStartDay),
    options,
  );
  const atEnd = agentResultsFromDaily(
    rows.filter((row) => row.date <= periodEndDay),
    options,
  );
  const peakBefore =
    peakProfitUsd != null
      ? Number(peakProfitUsd)
      : Math.max(0, before?.peakProfitUsd ?? 0);
  const valueAtStart =
    before &&
    daysBetween(before.endDay, periodStartDay) <= AGENT_BILL_START_READING_DAYS
      ? before.valueUsd
      : null;
  const endOk =
    atEnd &&
    atEnd.endDay > periodStartDay &&
    daysBetween(atEnd.endDay, periodEndDay) <= AGENT_BILL_END_READING_DAYS;
  const filled = {
    ...base,
    peakProfitBeforeUsd: peakBefore,
    peakProfitAfterUsd: peakBefore,
    valueAtStartUsd: valueAtStart,
  };
  if (!endOk) return { ...filled, reason: AGENT_BILL_REASONS.RESULTS_MISSING };

  const profitAtEnd = atEnd.profitUsd;
  const newProfit = round2(Math.max(0, profitAtEnd - peakBefore));
  const peakAfter = Math.max(peakBefore, profitAtEnd);
  const measured = {
    ...filled,
    profitAtEndUsd: profitAtEnd,
    newProfitUsd: newProfit,
    endReadingDay: atEnd.endDay,
    peakProfitAfterUsd: peakAfter,
  };

  if (plan.id === AGENT_PLAN_IDS.FIXED && valueAtStart == null) {
    return { ...measured, reason: AGENT_BILL_REASONS.RESULTS_MISSING };
  }
  const fee = agentPlanMonthFeeUsd(plan, {
    newProfitUsd: newProfit,
    accountValueUsd: valueAtStart,
  });
  let reason = AGENT_BILL_REASONS.CHARGED;
  if (plan.id === AGENT_PLAN_IDS.PROFIT_SHARE && fee === 0) {
    reason =
      newProfit === 0
        ? AGENT_BILL_REASONS.NO_NEW_PROFIT
        : AGENT_BILL_REASONS.BELOW_MINIMUM;
  }
  return { ...measured, feeUsd: fee, reason };
}

/** The bill in cents, as Stripe takes it. Null when there is nothing to charge. */
export function agentBillCents(bill) {
  if (!(bill?.feeUsd >= AGENT_PLAN_MIN_CHARGE_USD)) return null;
  return Math.round(bill.feeUsd * 100);
}

function usd(value) {
  return `$${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

/** The invoice line the customer reads, e.g. "Pay from profit: 15% of $1,240 new profit". */
export function agentBillDescription(bill) {
  const plan = agentPlanById(bill.planId);
  const span = `${bill.periodStartDay} to ${bill.periodEndDay}`;
  if (plan?.id === AGENT_PLAN_IDS.FIXED) {
    return `Buydy Agent, Fixed price for an account of ${usd(bill.valueAtStartUsd)} (${span})`;
  }
  const pct = Math.round((plan?.profitShare ?? 0) * 100);
  const capped =
    plan?.monthlyCapUsd != null && bill.feeUsd >= plan.monthlyCapUsd
      ? `, capped at ${usd(plan.monthlyCapUsd)}`
      : '';
  return `Buydy Agent, Pay from profit: ${pct}% of ${usd(bill.newProfitUsd)} new profit${capped} (${span})`;
}
