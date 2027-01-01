import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_PLAN_IDS,
  agentPlanById,
  agentPlanFeesForPath,
  agentPlanMonthFeeUsd,
  agentPlanOffer,
  agentResultsFromDaily,
  fixedMonthlyPriceUsd,
  isAgentPlanId,
  moneyPutIn,
  simulatedAgentResults,
} from '../../src/agentPlans/index.js';

const share = agentPlanById(AGENT_PLAN_IDS.PROFIT_SHARE);
const balanced = agentPlanById(AGENT_PLAN_IDS.BALANCED);
const fixed = agentPlanById(AGENT_PLAN_IDS.FIXED);

test('plan ids are the three plans', () => {
  assert.deepEqual(Object.values(AGENT_PLAN_IDS), [
    'profit_share',
    'balanced',
    'fixed',
  ]);
  assert.equal(isAgentPlanId('balanced'), true);
  assert.equal(isAgentPlanId('gold'), false);
});

test('money put in separates deposits from gains', () => {
  // Day 2 gains 10%; day 3 the account grows by 1,000 with no return: a deposit.
  const daily = [
    { nav: 10_000, growth: 1 },
    { nav: 11_000, growth: 1.1 },
    { nav: 12_000, growth: 1.1 },
  ];
  assert.deepEqual(moneyPutIn(daily), [10_000, 10_000, 11_000]);
  assert.deepEqual(
    moneyPutIn([
      { nav: 1, growth: 1 },
      { nav: null, growth: 1 },
    ]),
    [1, null],
  );
});

test('results start at the first connection and split into months', () => {
  const daily = [
    { date: '2026-12-20', nav: 9_000, growth: 0.9 },
    { date: '2027-01-15', nav: 10_000, growth: 1 },
    { date: '2027-02-14', nav: 10_500, growth: 1.05 },
    { date: '2027-02-16', nav: 10_200, growth: 1.02 },
    { date: '2027-03-15', nav: 12_000, growth: 1.1 }, // 10% return plus a 800 deposit
    { date: 'bad', nav: 1, growth: 1 },
  ];
  const results = agentResultsFromDaily(daily, { startDay: '2027-01-15' });
  assert.equal(results.startDay, '2027-01-15');
  assert.equal(results.endDay, '2027-03-15');
  assert.equal(results.startValueUsd, 10_000);
  assert.equal(results.valueUsd, 12_000);
  assert.equal(results.returnPct, 10);
  assert.equal(results.moneyAddedUsd, 1_000);
  assert.equal(results.profitUsd, 1_000);
  assert.equal(results.peakProfitUsd, 1_000);
  assert.deepEqual(
    results.monthly.map((row) => row.endDay),
    ['2027-02-14', '2027-03-15'],
  );
});

test('no results from fewer than two readable days', () => {
  assert.equal(
    agentResultsFromDaily([{ date: '2027-01-01', nav: 1, growth: 1 }]),
    null,
  );
  assert.equal(agentResultsFromDaily(null), null);
});

test('profit share charges 15% of new profit, nothing under $5, at most $300', () => {
  assert.equal(agentPlanMonthFeeUsd(share, { newProfitUsd: 600 }), 90);
  assert.equal(agentPlanMonthFeeUsd(share, { newProfitUsd: 30 }), 0);
  assert.equal(agentPlanMonthFeeUsd(share, { newProfitUsd: 0 }), 0);
  assert.equal(agentPlanMonthFeeUsd(share, { newProfitUsd: 50_000 }), 300);
});

test('balanced charges $9 plus 8% of new profit, at most $300', () => {
  assert.equal(agentPlanMonthFeeUsd(balanced, { newProfitUsd: 0 }), 9);
  assert.equal(agentPlanMonthFeeUsd(balanced, { newProfitUsd: 600 }), 57);
  assert.equal(agentPlanMonthFeeUsd(balanced, { newProfitUsd: 50_000 }), 300);
});

test('fixed price follows the account value at the start of the month', () => {
  assert.equal(fixedMonthlyPriceUsd(5_000), 9);
  assert.equal(fixedMonthlyPriceUsd(10_000), 9);
  assert.equal(fixedMonthlyPriceUsd(10_001), 25);
  assert.equal(fixedMonthlyPriceUsd(60_000), 99);
  assert.equal(fixedMonthlyPriceUsd(1_000_000), 299);
  assert.equal(fixedMonthlyPriceUsd(null), null);
  assert.equal(
    agentPlanMonthFeeUsd(fixed, { newProfitUsd: 0, accountValueUsd: 30_000 }),
    49,
  );
});

test('a loss is never charged twice: only profit above the best level counts', () => {
  // Up 1,000, down to -500, back to +1,200: new profit is 1,000 then 0 then 200.
  const months = [
    { profitUsd: 1_000, valueUsd: 11_000 },
    { profitUsd: -500, valueUsd: 9_500 },
    { profitUsd: 1_200, valueUsd: 11_200 },
  ];
  const fees = agentPlanFeesForPath(share, { months, startValueUsd: 10_000 });
  assert.deepEqual(fees.months, [150, 0, 30]);
  assert.equal(fees.totalUsd, 180);
  // A peak from the free months carries over.
  const after = agentPlanFeesForPath(share, {
    months: months.slice(2),
    peakProfitUsd: 1_500,
  });
  assert.deepEqual(after.months, [0]);
});

test('without results the offer suggests profit share and shows bad-month costs', () => {
  const offer = agentPlanOffer(null);
  assert.equal(offer.recommendedId, 'profit_share');
  assert.equal(offer.reason, 'no_results');
  const losing = Object.fromEntries(
    offer.plans.map((p) => [p.id, p.losingMonthUsd]),
  );
  assert.deepEqual(losing, { profit_share: 0, balanced: 9, fixed: null });
});

test('an account down since the start gets profit share', () => {
  const offer = agentPlanOffer(
    simulatedAgentResults({ accountValueUsd: 60_000, yearlyReturnPct: -10 }),
  );
  assert.equal(offer.reason, 'no_profit_yet');
  assert.equal(offer.recommendedId, 'profit_share');
  assert.equal(
    offer.plans.find((p) => p.id === 'profit_share').freeMonthsUsd,
    0,
  );
});

test('suggestion follows account size and results', () => {
  const pick = (value, pct) =>
    agentPlanOffer(
      simulatedAgentResults({ accountValueUsd: value, yearlyReturnPct: pct }),
    ).recommendedId;
  assert.equal(pick(3_000, 16), 'profit_share');
  assert.equal(pick(10_000, 16), 'profit_share');
  assert.equal(pick(25_000, 16), 'balanced');
  assert.equal(pick(60_000, 16), 'balanced');
});

test('at a 16% year profit share keeps Buydy near 15 to 17% of the profit', () => {
  for (const value of [10_000, 25_000, 60_000]) {
    const results = simulatedAgentResults({
      accountValueUsd: value,
      yearlyReturnPct: 16,
    });
    const year = agentPlanOffer(results).plans.find(
      (p) => p.id === 'profit_share',
    ).yearUsd;
    const yearProfit = results.valueUsd * (1.16 - 1);
    const sharePct = (year / yearProfit) * 100;
    assert.ok(sharePct >= 14.9 && sharePct <= 17, `${value}: ${sharePct}`);
  }
});
