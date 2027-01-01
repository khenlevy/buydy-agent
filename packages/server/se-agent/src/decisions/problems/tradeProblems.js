import { sellExitReasonCodes } from "../portfolioManager.js";
import {
  PROBLEM_TEXT_CAP,
  problemRow,
  SALE_REALIZED_PATH,
  SALE_REASON_PATH,
  upper,
} from "./problemRow.js";

const JOURNAL = "agent_trader_journal";

/** Paths a placed order proves present, so older order rows on them can close. */
export const PLACED_ORDER_PATHS = Object.freeze([
  "broker.tradingPermission",
  "broker.orderPlacement",
  "broker.gateway",
  "broker.order",
  "price.stored",
]);

function unverifiedSale(symbol) {
  return problemRow({
    symbol,
    decision: "sell",
    kind: "absent",
    locator: {
      field: "realizedPnlUsd",
      path: SALE_REALIZED_PATH,
      collection: JOURNAL,
      job: "persistTraderCycle",
    },
    reasonCode: "REALIZED_PNL_UNVERIFIED",
    problem: `${symbol} left the book with no verified realized P&L. The fill number is missing, so the sale is not counted.`,
  });
}

function saleWithoutReason(symbol, pnl) {
  return problemRow({
    symbol,
    decision: "sell",
    kind: "absent",
    locator: {
      field: "exitReasonCodes",
      path: SALE_REASON_PATH,
      collection: JOURNAL,
      job: "executeOpenMarketSell",
    },
    reasonCode: "SALE_REASON_MISSING",
    problem: `${symbol} realized ${pnl} with no sell reason. Expected stop_loss_breached, trailing_stop_breached, take_profit_reached, thesis_dcf_broken, cash_quality_broken, entry_bar_lost, entry_edge_halved, maintenance_upside_floor, or upside_below_maintenance_floor.`,
  });
}

/**
 * A book close is analyzed only when the realized number and a sell reason are both stored.
 * A missing number is not zero. A number without a sell reason is not analyzed.
 * @param {Array<object>} closes
 */
export function saleCloseFacts(closes) {
  const problems = [];
  const present = [];
  for (const row of closes || []) {
    const symbol = upper(row?.buydySymbol || row?.symbol);
    if (!symbol) continue;
    const pnl = row?.realizedPnlUsd;
    if (typeof pnl !== "number" || !Number.isFinite(pnl)) {
      problems.push(unverifiedSale(symbol));
      continue;
    }
    present.push(`${symbol}:${SALE_REALIZED_PATH}`);
    if (!sellExitReasonCodes(row?.exitReasonCodes).length) {
      problems.push(saleWithoutReason(symbol, pnl));
      continue;
    }
    present.push(`${symbol}:${SALE_REASON_PATH}`);
  }
  return { problems, present };
}

/**
 * Ordered rules for a refused buy. The first match names the code, path, field, and job.
 * `buy_check_failed` and any `ibkr_*` reason fall through to the generic broker order row.
 */
const ORDER_RULES = Object.freeze([
  {
    when: ({ reason }) => reason === "no_stored_price",
    fact: () => ["NO_STORED_PRICE", "price.stored", "no_stored_price", "extractStoredCompanyPrice"],
  },
  {
    when: ({ reason }) => reason === "trade_plan_unavailable",
    fact: () => [
      "TRADE_PLAN_UNAVAILABLE",
      "plan.inputs",
      "trade_plan_unavailable",
      "clampTradePlan",
    ],
  },
  {
    when: ({ reason }) => reason === "placement_disabled",
    fact: () => [
      "PLACEMENT_DISABLED",
      "broker.orderPlacement",
      "placement_disabled",
      "ibkr-gateway",
    ],
  },
  {
    when: ({ reason, error }) =>
      reason === "ibkr_whatif_rejected" || /no trading permission/i.test(error),
    fact: () => [
      "NO_TRADING_PERMISSION",
      "broker.tradingPermission",
      "tradingPermission",
      "ibkr-permissions",
    ],
  },
  {
    when: ({ reason, error }) =>
      reason === "buy_check_failed" && /503|service unavailable/i.test(error),
    fact: () => ["GATEWAY_UNAVAILABLE", "broker.gateway", "gateway", "ibkr-gateway"],
  },
  {
    when: ({ reason }) => reason === "buy_check_failed" || reason.startsWith("ibkr_"),
    fact: ({ reason }) => [
      (reason || "BUY_CHECK_FAILED").toUpperCase(),
      "broker.order",
      reason || "buy_check_failed",
      "ibkr-order",
    ],
  },
]);

export function orderAttemptProblem(attempt) {
  if (!attempt || attempt.placed === true) return null;
  const symbol = upper(attempt.symbol);
  if (!symbol) return null;
  const input = {
    reason: String(attempt.reason || ""),
    error: String(attempt.error || ""),
  };
  const rule = ORDER_RULES.find((item) => item.when(input));
  if (!rule) return null;
  const [reasonCode, path, field, job] = rule.fact(input);
  return problemRow({
    symbol,
    decision: "order",
    kind: "absent",
    locator: { field, path, collection: JOURNAL, job },
    reasonCode,
    problem: `${symbol} buy did not place (${reasonCode}). ${input.error || input.reason}`.slice(
      0,
      PROBLEM_TEXT_CAP
    ),
  });
}
