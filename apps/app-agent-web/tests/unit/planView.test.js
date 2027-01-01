import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { listenAgentServer } from "../../src/agentServer.js";
import {
  planModel,
  planStartDay,
  renderPlan,
} from "../../src/trace/planView.js";

const PAY_URL = "https://app.buydy.co/agent-token?from=agent";

/**
 * IBKR's daily series as `portfolio.json` keeps it: an account of $40,000 from Jan 2 that grows
 * 0.1% a trading day, with $2,000 added on Feb 1.
 */
function ibkrSeries() {
  const points = [];
  let growth = 1;
  let nav = 40_000;
  for (
    let t = Date.parse("2027-01-02");
    t <= Date.parse("2027-03-31");
    t += 86_400_000
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    const day = new Date(t).getUTCDay();
    if (day === 0 || day === 6) continue;
    if (points.length) {
      growth *= 1.001;
      nav *= 1.001;
    }
    if (date === "2027-02-01") nav += 2_000;
    points.push({ date, nav: Math.round(nav * 100) / 100, growth });
  }
  return { accountId: "U1", performance: { points } };
}

const STARTED = {
  access: "active",
  accessStartedAt: "2027-01-15T12:00:00.000Z",
  accessEndsAt: "2027-04-15T12:00:00.000Z",
  paidThrough: null,
};

test("results start on the agent's first connection, not on the first IBKR day", () => {
  assert.equal(planStartDay(STARTED), "2027-01-15");
  const model = planModel({ portfolio: ibkrSeries(), access: STARTED });
  assert.equal(model.results.startDay, "2027-01-15");
  assert.equal(model.results.endDay, "2027-03-31");
  assert.equal(
    model.results.moneyAddedUsd > 1_990 && model.results.moneyAddedUsd < 2_010,
    true,
  );
  // Profit leaves the $2,000 deposit out.
  const gain =
    model.results.valueUsd -
    model.results.startValueUsd -
    model.results.moneyAddedUsd;
  assert.ok(Math.abs(model.results.profitUsd - gain) < 0.02);
  assert.ok(model.results.returnPct > 5 && model.results.returnPct < 6);
});

test("the owner's agent has no start date, so results start at IBKR's first day", () => {
  const model = planModel({
    portfolio: ibkrSeries(),
    access: { access: "owner" },
  });
  assert.equal(model.results.startDay, "2027-01-04");
});

test("customers see no plans until they are live; the owner's page does", () => {
  assert.equal(
    planModel({ portfolio: ibkrSeries(), access: STARTED }).offer,
    null,
  );
  const owner = planModel({
    portfolio: ibkrSeries(),
    access: STARTED,
    showPlans: true,
  });
  assert.deepEqual(
    owner.offer.plans.map((plan) => plan.id),
    ["profit_share", "fixed"],
  );
  assert.equal(
    owner.offer.plans.find((plan) => plan.id === "fixed").fixedMonthlyUsd,
    49,
  );
  assert.equal(
    owner.offer.plans.find((plan) => plan.id === "profit_share").losingMonthUsd,
    0,
  );
});

test("free: the end date, the results, and no choose button yet", () => {
  const html = renderPlan(
    planModel({ portfolio: ibkrSeries(), access: STARTED, showPlans: true }),
    PAY_URL,
  );
  assert.match(html, /Free until Apr 15, 2027/);
  assert.match(html, /Since the agent started on Jan 15, 2027/);
  assert.match(html, /Not counting the \$2,0\d\d you added/);
  assert.match(html, /You pick one when your free months end on Apr 15, 2027/);
  assert.doesNotMatch(html, /Choose /);
});

test("frozen: each plan links to the payment page with that plan", () => {
  const html = renderPlan(
    planModel({
      portfolio: ibkrSeries(),
      access: { ...STARTED, access: "ended" },
      showPlans: true,
    }),
    PAY_URL,
  );
  assert.match(html, /Frozen/);
  assert.match(html, /agent-token\?from=agent&amp;plan=profit_share/);
  assert.match(html, /agent-token\?from=agent&amp;plan=fixed/);
  assert.match(html, /Best for you/);
});

test("frozen without live plans: one pay button", () => {
  const html = renderPlan(
    planModel({
      portfolio: ibkrSeries(),
      access: { ...STARTED, access: "ended" },
    }),
    PAY_URL,
  );
  assert.match(html, /Pay to resume the agent/);
  assert.doesNotMatch(html, /plan=/);
});

test("without IBKR's daily series there are no numbers, never zeros", () => {
  const html = renderPlan(
    planModel({ portfolio: {}, access: STARTED }),
    PAY_URL,
  );
  assert.match(html, /after the agent's first two days with IBKR/);
  assert.doesNotMatch(html, /\$0/);
});

test("/api/plan answers from this computer's files and Buydy's dates", async () => {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-plan-"));
  fs.writeFileSync(
    path.join(logDir, "portfolio.json"),
    JSON.stringify(ibkrSeries()),
  );
  const server = await listenAgentServer({
    port: 0,
    controls: false,
    logDir,
    env: { AGENT_PROFILE: "live" },
    buydyConnected: () => true,
    readAgentAccess: async () => ({ ...STARTED, access: "ended" }),
  });
  try {
    const body = await (
      await fetch(`http://127.0.0.1:${server.address().port}/api/plan`)
    ).json();
    assert.match(body.html, /Since the agent started on Jan 15, 2027/);
    assert.match(body.html, /plan=profit_share/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a failed payment asks for a new card, not a new plan", () => {
  const html = renderPlan(
    planModel({
      portfolio: null,
      access: { access: "past_due" },
      showPlans: true,
    }),
    "https://app.buydy.co/agent-token",
  );
  assert.match(html, /Payment failed/);
  assert.match(html, /Update your card/);
  assert.doesNotMatch(html, /Pick one to resume/);
});

test("a paying customer sees this month's charge so far", () => {
  const html = renderPlan(
    planModel({
      portfolio: null,
      access: {
        access: "paid",
        paidThrough: "2027-06-15T00:00:00.000Z",
        monthSoFar: {
          planId: "profit_share",
          feeUsd: 18.6,
          newProfitUsd: 124,
          periodEnd: "2027-06-15T00:00:00.000Z",
        },
      },
    }),
    PAY_URL,
  );
  assert.match(html, /This month so far: \$18\.60 on Pay from profit/);
});
