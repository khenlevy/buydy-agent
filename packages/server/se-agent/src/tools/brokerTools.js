import { isRealMoneyBroker } from "../execution/liveTradingGate.js";
import { assertBrokerTenantAccess } from "../context/agentExecutionContext.js";
import { loadBrokerPortfolioSnapshot } from "../decisions/portfolioManager.js";
import { floorToBrokerLot } from "../decisions/boardLot.js";
import { claimBuyIntent } from "../decisions/orderIntent.js";
import { createTool } from "./createTool.js";
import { computeDeterministicTradeSizing } from "./broker/tradeSizing.js";
import { riskWithEntry, snapshotBudget } from "./broker/orderRisk.js";
import {
  ACCOUNT_INPUT_SCHEMA,
  INSTRUMENT_INPUT_SCHEMA,
  LIMIT_ORDER_INPUT_SCHEMA,
  SIZING_INPUT_SCHEMA,
} from "./broker/brokerToolSchemas.js";

export { computeDeterministicTradeSizing };

function orderSymbol(order) {
  return order.buydySymbol || order.symbol;
}

function isBuy(order) {
  return String(order.side || "").toUpperCase() === "BUY";
}

/** A BUY rounded down to the broker's board lot. Throws when the lot is unknown or rounds to zero. */
async function boardLotOrder(broker, order) {
  if (!isBuy(order)) return order;
  const lot = await floorToBrokerLot(broker, orderSymbol(order), order.quantity, {
    isin: order.isin,
    currency: order.priceCurrency || order.currency,
  });
  if (lot.reason === "lot_size_unknown") {
    const err = new Error(`No board lot from the broker for ${orderSymbol(order)}; order refused.`);
    err.code = "LOT_SIZE_UNKNOWN";
    err.reason = "lot_size_unknown";
    err.statusCode = 400;
    throw err;
  }
  if (lot.quantity <= 0) {
    const err = new Error(
      `Board lot for ${orderSymbol(order)} is ${lot.lotSize} shares; ${order.quantity} rounds to 0.`
    );
    err.code = "EXCEEDS_LOT_BUDGET";
    err.statusCode = 400;
    throw err;
  }
  return { ...order, quantity: lot.quantity };
}

function assertRiskAllowed(risk) {
  if (risk.allowed) return;
  const err = new Error(`Order rejected by riskGate: ${risk.reasons.join(",")}`);
  err.statusCode = 400;
  err.risk = risk;
  throw err;
}

/** One buy per symbol per trading day: a second claim is refused before the broker is called. */
async function assertBuyIntentClaimed(order) {
  if (!isBuy(order)) return;
  const intent = await claimBuyIntent(orderSymbol(order));
  if (intent.ok) return;
  const err = new Error(
    `Buy intent for ${orderSymbol(order)} is already locked for this trading day.`
  );
  err.code = "ORDER_INTENT_LOCKED";
  err.statusCode = 409;
  throw err;
}

/**
 * Create broker read/sizing/preview/execution tools from any `BrokerAdapter` (`paper-local`, `paper-db`, `ibkr-paper`, `ibkr-live`).
 *
 * Security guardrails:
 * 1. `place_limit_order` is omitted from the tool list unless `allowOrderPlacement === true`,
 *    and always omitted on a real-money broker (`isRealMoneyBroker`).
 * 2. Every tool verifies tenant ownership via `assertBrokerTenantAccess(broker, context)` when `context` is present.
 *
 * @param {import("../execution/BrokerAdapter.js").BrokerAdapter} broker
 * @param {{ allowOrderPlacement?: boolean, provider?: object }} [options]
 */
export function createBrokerTools(broker, options = {}) {
  if (!broker) return [];
  const { allowOrderPlacement = false, provider = null } = options;
  const gates = { broker, provider };

  function guardTenant(context, ...access) {
    if (context) assertBrokerTenantAccess(broker, context, ...access);
  }

  const tools = [
    createTool({
      name: "get_broker_account_and_positions",
      description:
        "Fetch current broker account cash/buying power summary and open portfolio positions.",
      inputSchema: ACCOUNT_INPUT_SCHEMA,
      async execute(_input, context) {
        guardTenant(context);
        const snapshot = await loadBrokerPortfolioSnapshot(broker);
        const { rawSummary: _rawSummary, ...account } = snapshot.account || {};
        void _rawSummary;
        const { positions, openOrders } = snapshot;
        const budget = snapshotBudget({ account, positions, openOrders }, context);
        return { account, positions, openOrders, budget };
      },
    }),

    createTool({
      name: "calculate_trade_sizing_and_risk",
      description:
        "Deterministic quantitative calculator for position sizing, bracket stop-loss/take-profit levels, reward-to-risk ratio (R:R), and riskGate validation based on live account equity and cash.",
      inputSchema: SIZING_INPUT_SCHEMA,
      async execute(input = {}, context) {
        guardTenant(context);
        const { account, positions, openOrders } = await loadBrokerPortfolioSnapshot(broker);
        return computeDeterministicTradeSizing(
          input,
          account,
          positions,
          context?.riskLimits || {},
          openOrders
        );
      },
    }),

    createTool({
      name: "resolve_broker_instrument",
      description:
        "Resolve a Buydy symbol (e.g. AAPL.US, TEL.OL) and optional ISIN/currency to a broker contract ID (conid).",
      inputSchema: INSTRUMENT_INPUT_SCHEMA,
      async execute(input = {}, context) {
        guardTenant(context);
        return broker.resolveInstrumentConid(input.buydySymbol, {
          isin: input.isin,
          currency: input.currency,
        });
      },
    }),

    createTool({
      name: "preview_limit_order",
      description:
        "Dry-run a limit order through the deterministic riskGate and broker What-If margin/commission simulator without placing a trade.",
      inputSchema: LIMIT_ORDER_INPUT_SCHEMA,
      async execute(input = {}, context) {
        guardTenant(context);
        const order = { ...input, orderType: "LMT" };
        const risk = await riskWithEntry(gates, order, context);
        if (!risk.allowed) {
          return { simulated: true, risk, order, whatIf: null };
        }
        return broker.previewOrder(order);
      },
    }),
  ];

  // Hard rule 11: the model never holds an order tool on a real-money account.
  // Code places live orders (`openMarketBuy.js`); the model only researches.
  if (allowOrderPlacement && !isRealMoneyBroker(broker)) {
    tools.push(
      createTool({
        name: "place_limit_order",
        description:
          "Submit a risk-gated limit order (with optional server-side stopLossPrice and takeProfitPrice bracket) to the active broker adapter.",
        inputSchema: LIMIT_ORDER_INPUT_SCHEMA,
        async execute(input = {}, context) {
          guardTenant(context, { requirePlacementPermission: true });
          const order = await boardLotOrder(broker, { ...input, orderType: "LMT" });
          assertRiskAllowed(await riskWithEntry(gates, order, context));
          await assertBuyIntentClaimed(order);
          return broker.placeOrder(order);
        },
      })
    );
  }

  return tools;
}
