import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_BILL_REASONS,
  agentBillCents,
  agentBillDescription,
  agentPeriodBill,
} from '../../src/agentPlans/index.js';

/** Daily rows: every calendar day from `from` to `to`, growing by `daily` each day. */
function series(
  from,
  to,
  { start = 40_000, daily = 0.0005, deposits = {} } = {},
) {
  const rows = [];
  let growth = 1;
  let nav = start;
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    if (rows.length) {
      growth *= 1 + daily;
      nav *= 1 + daily;
    }
    if (deposits[date]) nav += deposits[date];
    rows.push({ date, nav, growth });
  }
  return rows;
}

const FIRST = {
  accessStartDay: '2027-01-15',
  periodStartDay: '2027-04-15',
  periodEndDay: '2027-05-15',
};

test('profit share: 15% of profit above the best free-months level', () => {
  const daily = series('2027-01-15', '2027-05-15');
  const bill = agentPeriodBill({ planId: 'profit_share', daily, ...FIRST });
  assert.equal(bill.reason, AGENT_BILL_REASONS.CHARGED);
  const gain = bill.profitAtEndUsd - bill.peakProfitBeforeUsd;
  assert.ok(Math.abs(bill.newProfitUsd - gain) < 0.01);
  assert.ok(
    Math.abs(bill.feeUsd - Math.round(gain * 0.15 * 100) / 100) < 0.011,
  );
  assert.equal(bill.peakProfitAfterUsd, bill.profitAtEndUsd);
  assert.equal(agentBillCents(bill), Math.round(bill.feeUsd * 100));
});

test('profit share: a deposit is not profit', () => {
  const plain = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-15'),
    ...FIRST,
  });
  const deposited = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-15', {
      deposits: { '2027-04-20': 10_000 },
    }),
    ...FIRST,
  });
  // The deposit earns a little itself after it lands, but the $10,000 is never billed.
  assert.ok(deposited.feeUsd - plain.feeUsd < 20);
});

test('profit share: a losing month costs $0, and winning the loss back is free', () => {
  const daily = series('2027-01-15', '2027-05-15', { daily: -0.001 });
  const bill = agentPeriodBill({ planId: 'profit_share', daily, ...FIRST });
  assert.equal(bill.feeUsd, 0);
  assert.equal(bill.reason, AGENT_BILL_REASONS.NO_NEW_PROFIT);

  // Later: the account climbs, but stays under the best level it reached before.
  const recover = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-06-15'),
    accessStartDay: FIRST.accessStartDay,
    periodStartDay: '2027-05-15',
    periodEndDay: '2027-06-15',
    peakProfitUsd: 5_000,
  });
  assert.ok(recover.profitAtEndUsd > 0 && recover.profitAtEndUsd < 5_000);
  assert.equal(recover.feeUsd, 0);
  assert.equal(recover.reason, AGENT_BILL_REASONS.NO_NEW_PROFIT);
  assert.equal(recover.peakProfitAfterUsd, 5_000);
});

test('profit share: under $5 is not charged, and over $300 is capped', () => {
  const tiny = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-15', { start: 1_000, daily: 0.0002 }),
    ...FIRST,
  });
  assert.equal(tiny.feeUsd, 0);
  assert.equal(tiny.reason, AGENT_BILL_REASONS.BELOW_MINIMUM);
  assert.equal(agentBillCents(tiny), null);

  const big = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-15', { start: 500_000, daily: 0.002 }),
    ...FIRST,
  });
  assert.equal(big.feeUsd, 300);
  assert.match(agentBillDescription(big), /capped at \$300/);
});

test('fixed: the band of the account value at the month start, in good and bad months', () => {
  const up = agentPeriodBill({
    planId: 'fixed',
    daily: series('2027-01-15', '2027-05-15'),
    ...FIRST,
  });
  assert.equal(up.feeUsd, 49);
  const down = agentPeriodBill({
    planId: 'fixed',
    daily: series('2027-01-15', '2027-05-15', { daily: -0.0005 }),
    ...FIRST,
  });
  assert.equal(down.feeUsd, 49);
  assert.match(
    agentBillDescription(up),
    /Fixed price for an account of \$4\d,\d{3}/,
  );
});

test('no reading near the month end: nothing is computed, nothing is guessed', () => {
  const bill = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-01'),
    ...FIRST,
  });
  assert.equal(bill.feeUsd, null);
  assert.equal(bill.reason, AGENT_BILL_REASONS.RESULTS_MISSING);
  assert.equal(agentBillCents(bill), null);
  // The best level does not move, so the next month still measures from it.
  assert.equal(bill.peakProfitAfterUsd, bill.peakProfitBeforeUsd);
});

test('a weekend-early reading still closes the month', () => {
  const bill = agentPeriodBill({
    planId: 'profit_share',
    daily: series('2027-01-15', '2027-05-12'),
    ...FIRST,
  });
  assert.equal(bill.endReadingDay, '2027-05-12');
  assert.equal(bill.reason, AGENT_BILL_REASONS.CHARGED);
});

test('fixed without a start reading is not charged', () => {
  const bill = agentPeriodBill({
    planId: 'fixed',
    daily: series('2027-04-25', '2027-05-15'),
    ...FIRST,
  });
  assert.equal(bill.feeUsd, null);
  assert.equal(bill.reason, AGENT_BILL_REASONS.RESULTS_MISSING);
});

test('an unknown plan is never charged', () => {
  const bill = agentPeriodBill({ planId: 'gold', daily: [], ...FIRST });
  assert.equal(bill.reason, AGENT_BILL_REASONS.UNKNOWN_PLAN);
  assert.equal(agentBillCents(bill), null);
});
