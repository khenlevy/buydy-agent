// Single job: the Plan tab of the agent page. It shows the customer's real results since the agent
// started, from IBKR's daily series on this computer (`portfolio.json`), the free months' dates that
// Buydy gives, and what each paid plan would cost at those results. The math is the shared
// `@buydy/iso-business-types/agentPlans`, the same the payment screen uses.
import {
  AGENT_FIXED_PRICE_BANDS,
  AGENT_PLAN_IDS,
  agentPlanOffer,
  agentResultsFromDaily,
} from "@buydy/iso-business-types/agentPlans";
import { esc } from "./portfolioFormat.js";

export function planStyles() {
  return `
    .plan-wrap { display: grid; gap: 12px; max-width: 880px; }
    .plan-card { border: 1px solid #263140; border-radius: 14px; background: #121820; padding: 16px; }
    .plan-card h2 { margin: 0; font-size: 16px; color: #fff; }
    .plan-card .plan-sub { margin: 4px 0 0; color: #8b98aa; font-size: 13px; }
    .plan-state { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .plan-state .pill.ok { color: #b7ebc8; background: #173226; }
    .plan-state .pill.warn { color: #f4e3b5; background: #2a2212; }
    .plan-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-top: 14px; }
    .plan-stat { border: 1px solid #1f2936; border-radius: 12px; background: #0f141b; padding: 12px 14px; }
    .plan-stat p { display: flex; align-items: center; gap: 6px; margin: 0; color: #8b98aa; font-size: 12px; }
    .plan-stat b { display: block; margin-top: 4px; font-size: 24px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
    .plan-note { margin: 10px 0 0; color: #8b98aa; font-size: 12px; }
    .plan-options { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; margin-top: 14px; }
    .plan-option { display: flex; flex-direction: column; gap: 10px; border: 1px solid #263140; border-radius: 12px; background: #0f141b; padding: 14px; }
    .plan-option.best { border-color: #2f6bff; box-shadow: 0 0 0 1px #2f6bff inset; }
    .plan-option header { display: flex; align-items: center; gap: 8px; }
    .plan-option h3 { margin: 0; font-size: 15px; color: #fff; }
    .plan-option .best-tag { margin-left: auto; padding: 1px 8px; border-radius: 99px; background: rgba(47, 107, 255, 0.18); color: #9ec1ff; font-size: 12px; font-weight: 650; }
    .plan-price { margin: 0; font-size: 28px; font-weight: 700; letter-spacing: -0.02em; color: #fff; }
    .plan-price small { margin-left: 4px; color: #8b98aa; font-size: 13px; font-weight: 500; }
    .plan-rows { margin: 0; padding: 0; list-style: none; border-top: 1px solid #1f2936; }
    .plan-rows li { display: flex; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid #1f2936; font-size: 13px; color: #c5d0de; }
    .plan-rows li span:first-child { color: #8b98aa; }
    .plan-rows li b { font-variant-numeric: tabular-nums; }
    .plan-btn { display: inline-block; padding: 9px 14px; border-radius: 10px; background: #2f6bff; color: #fff; font-weight: 650; font-size: 14px; text-align: center; text-decoration: none; }
    .plan-btn:hover { background: #245bff; }
    .plan-btn.quiet { background: #1c2633; color: #c5d0de; }
    .plan-btn.quiet:hover { background: #243040; }
    [data-panel="plan"] .up { color: #7dcea0; }
    [data-panel="plan"] .down { color: #ffd0b0; }
  `;
}

const HINTS = Object.freeze({
  value:
    "What your Interactive Brokers account is worth: cash plus positions, from IBKR's daily figures.",
  profit:
    "Money the agent made: account value now, minus the money you put in (the value when the agent started, plus deposits, minus withdrawals).",
  return:
    "How much the account grew since the agent started, in percent. Deposits and withdrawals don't change it.",
  newProfit:
    "Profit above your account's best level so far. Money you add doesn't count, and winning back a loss is free. A month without new profit costs $0.",
  year: "What the plan would cost over 12 months if the account keeps the pace it had since the agent started.",
  best: "The plan that costs you least when a flat year is as likely as a year at your pace.",
});

function hint(text) {
  const safe = esc(text);
  return `<button type="button" class="hint" aria-label="${safe}" data-hint="${safe}">i</button>`;
}

function usd(value, digits = 0) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  const text = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${n < 0 ? "-" : ""}$${text}`;
}

function signedUsd(value) {
  if (value == null) return "—";
  const text = `${value > 0 ? "+" : ""}${usd(value)}`;
  if (!value) return esc(text);
  return `<span class="${value > 0 ? "up" : "down"}">${esc(text)}</span>`;
}

function signedPct(value) {
  if (value == null) return "—";
  const text = `${value > 0 ? "+" : ""}${Number(value).toFixed(2)}%`;
  if (!value) return esc(text);
  return `<span class="${value > 0 ? "up" : "down"}">${esc(text)}</span>`;
}

/** "Apr 15, 2027" for a `YYYY-MM-DD` day or an ISO time, read as a calendar day. */
function dayText(value) {
  if (!value) return "";
  const time = Date.parse(
    value.length === 10 ? `${value}T00:00:00.000Z` : value,
  );
  if (Number.isNaN(time)) return "";
  return new Date(time).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function fixedBandsText() {
  return AGENT_FIXED_PRICE_BANDS.map((band) =>
    band.upToUsd == null
      ? `Above that: $${band.monthlyUsd}`
      : `Up to ${usd(band.upToUsd)}: $${band.monthlyUsd}`,
  ).join("\n");
}

/**
 * The first day that counts: the agent's first connection. The owner's agent and unlimited access
 * have none, so their results start at the first day of IBKR's series.
 *
 * @param {{ accessStartedAt?: string|null }|null} access
 */
export function planStartDay(access) {
  const started = access?.accessStartedAt;
  return typeof started === "string" && started.length >= 10
    ? started.slice(0, 10)
    : null;
}

/**
 * Everything the Plan tab shows, from the files and Buydy's answer. No HTML.
 *
 * @param {{ portfolio?: { performance?: { points?: object[] } }|null, access?: object|null, showPlans?: boolean }} input
 */
export function planModel({ portfolio, access = null, showPlans = false }) {
  const startDay = planStartDay(access);
  const results = agentResultsFromDaily(portfolio?.performance?.points || [], {
    startDay,
  });
  const offer = agentPlanOffer(results);
  return {
    access: access?.access || null,
    accessEndsAt: access?.accessEndsAt || null,
    paidThrough: access?.paidThrough || null,
    monthSoFar: access?.monthSoFar || null,
    results,
    offer: showPlans ? offer : null,
  };
}

const planName = (id) =>
  id === AGENT_PLAN_IDS.PROFIT_SHARE ? "Pay from profit" : "Fixed price";

/** " This month so far: $18.60 on Pay from profit, billed Jun 15." or "". */
function monthSoFarText(month) {
  if (!month || month.feeUsd == null) return "";
  const name = planName(month.planId);
  const when = month.periodEnd
    ? `, billed ${esc(dayText(month.periodEnd))}`
    : "";
  return ` This month so far: ${esc(usd(month.feeUsd, 2))} on ${esc(name)}${when}.`;
}

function stateLine(model) {
  const { access, accessEndsAt, paidThrough } = model;
  if (access === "ended") {
    return `<span class="pill warn">Frozen</span><span class="plan-sub">Your free months ended on ${esc(dayText(accessEndsAt))}. Pick a plan to resume.</span>`;
  }
  if (access === "past_due") {
    return `<span class="pill warn">Payment failed</span><span class="plan-sub">Your last payment did not go through. Update your card to resume.</span>`;
  }
  if (access === "active") {
    return `<span class="pill ok">Free</span><span class="plan-sub">Free until ${esc(dayText(accessEndsAt))}.</span>`;
  }
  if (access === "not_started") {
    return `<span class="pill ok">Free</span><span class="plan-sub">Your 3 free months start when the agent first connects.</span>`;
  }
  if (access === "paid") {
    return `<span class="pill ok">Paid</span><span class="plan-sub">${paidThrough ? `Paid through ${esc(dayText(paidThrough))}.` : "Your plan is active."}${monthSoFarText(model.monthSoFar)}</span>`;
  }
  if (access === "owner" || access === "unlimited") {
    return `<span class="pill ok">Unlimited</span><span class="plan-sub">No payment needed.</span>`;
  }
  return "";
}

function stat(label, help, value) {
  return `<div class="plan-stat"><p>${esc(label)} ${hint(help)}</p><b>${value}</b></div>`;
}

function renderResults(results, access) {
  if (!results) {
    return `<section class="plan-card">
        <h2>Your results</h2>
        <p class="plan-sub">They show here after the agent's first two days with IBKR.</p>
      </section>`;
  }
  const since =
    access === "owner" || access === "unlimited"
      ? `From ${dayText(results.startDay)}`
      : `Since the agent started on ${dayText(results.startDay)}`;
  const moved = results.moneyAddedUsd;
  const movedNote =
    moved > 0
      ? ` Not counting the ${usd(moved)} you added.`
      : moved < 0
        ? ` Not counting the ${usd(-moved)} you took out.`
        : "";
  return `<section class="plan-card">
      <h2>Your results</h2>
      <p class="plan-sub">${esc(since)}, to ${esc(dayText(results.endDay))}.</p>
      <div class="plan-stats">
        ${stat("Account value", HINTS.value, esc(usd(results.valueUsd)))}
        ${stat("Profit", HINTS.profit, signedUsd(results.profitUsd))}
        ${stat("Return", HINTS.return, signedPct(results.returnPct))}
      </div>
      <p class="plan-note">Real figures from your Interactive Brokers account.${esc(movedNote)}</p>
    </section>`;
}

function planUrl(payUrl, id) {
  try {
    const url = new URL(payUrl);
    url.searchParams.set("plan", id);
    return url.toString();
  } catch {
    return payUrl;
  }
}

function option(plan, { best, choose, payUrl }) {
  const share = plan.id === AGENT_PLAN_IDS.PROFIT_SHARE;
  const name = planName(plan.id);
  const price = share
    ? `${plan.profitSharePct}%<small>of new profit</small> ${hint(HINTS.newProfit)}`
    : `${esc(usd(plan.fixedMonthlyUsd))}<small>a month</small> ${hint(`Set by account size:\n${fixedBandsText()}`)}`;
  const year = plan.yearUsd == null ? "—" : `~${usd(plan.yearUsd)}`;
  const button = choose
    ? `<a class="plan-btn${best ? "" : " quiet"}" href="${esc(planUrl(payUrl, plan.id))}" target="_blank" rel="noopener noreferrer">Choose ${esc(name)}</a>`
    : "";
  return `<article class="plan-option${best ? " best" : ""}">
      <header><h3>${esc(name)}</h3>${best ? `<span class="best-tag">Best for you</span>${hint(HINTS.best)}` : ""}</header>
      <p class="plan-price">${price}</p>
      <ul class="plan-rows">
        <li><span>Bad month</span><b>${esc(usd(plan.losingMonthUsd))}</b></li>
        <li><span>A year at your pace ${hint(HINTS.year)}</span><b>${esc(year)}</b></li>
      </ul>
      ${button}
    </article>`;
}

function renderPlans(model, payUrl) {
  const { offer, access, accessEndsAt } = model;
  if (access === "past_due") {
    // Already on a plan: the card needs fixing, not a new plan.
    return `<section class="plan-card">
        <h2>Update your card</h2>
        <p class="plan-sub">Your last payment did not go through. Update your card on Buydy, and the agent resumes within a minute.</p>
        <p style="margin:12px 0 0"><a class="plan-btn" href="${esc(payUrl)}" target="_blank" rel="noopener noreferrer">Update your card</a></p>
      </section>`;
  }
  const ended = access === "ended";
  if (!offer) {
    if (!ended) return "";
    return `<section class="plan-card">
        <h2>Resume the agent</h2>
        <p class="plan-sub">Pay on Buydy, and the agent resumes within a minute.</p>
        <p style="margin:12px 0 0"><a class="plan-btn" href="${esc(payUrl)}" target="_blank" rel="noopener noreferrer">Pay to resume the agent</a></p>
      </section>`;
  }
  const when = ended
    ? "Pick one to resume the agent. You pay on Buydy, and it resumes within a minute."
    : accessEndsAt
      ? `You pick one when your free months end on ${dayText(accessEndsAt)}.`
      : "You pick one when your free months end.";
  const options = offer.plans
    .map((plan) =>
      option(plan, {
        best: plan.id === offer.recommendedId,
        choose: ended,
        payUrl,
      }),
    )
    .join("");
  return `<section class="plan-card">
      <h2>${ended ? "Pick a plan" : "After your free months"}</h2>
      <p class="plan-sub">${esc(when)}</p>
      <div class="plan-options">${options}</div>
      <p class="plan-note">Prices use your results above. Cancel any time.</p>
    </section>`;
}

/**
 * The Plan tab's content. `payUrl` is the Buydy payment page.
 *
 * @param {ReturnType<typeof planModel>} model
 * @param {string} payUrl
 */
export function renderPlan(model, payUrl) {
  const state = stateLine(model);
  return `<div class="plan-wrap">
      ${state ? `<div class="plan-state">${state}</div>` : ""}
      ${renderResults(model.results, model.access)}
      ${renderPlans(model, payUrl)}
    </div>`;
}

/** The server renders the tab; the page asks each minute and shows the tab once it answers. */
export const PLAN_CLIENT_SCRIPT = `async function refreshPlan() {
      const slot = document.querySelector('[data-plan]');
      if (!slot || document.hidden) return;
      try {
        const res = await fetch('/api/plan', { cache: 'no-store' });
        if (!res.ok) return;
        const body = await res.json();
        if (typeof body.html !== 'string') return;
        slot.innerHTML = body.html;
        document.querySelectorAll('.view-bar [data-view="plan"], [data-access-plan]').forEach((btn) => { btn.hidden = false; });
      } catch (e) {}
    }
    refreshPlan();
    setInterval(refreshPlan, 60000);`;
