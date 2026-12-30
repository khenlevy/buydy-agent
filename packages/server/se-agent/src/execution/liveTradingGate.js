import { resolveRiskLimitsFromEnv } from "./riskGate/limits.js";

/** Broker modes that move real money. Everything else is a paper book. */
export const REAL_MONEY_BROKER_MODES = Object.freeze(["ibkr-live", "bybit-live"]);

/** `agent`: only positions with an agent thesis are managed. `all`: every position (paper only). */
export const POSITION_SCOPES = Object.freeze(["agent", "all"]);

function text(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

function brokerModeOf(env) {
  return text(env.AGENT_BROKER_MODE) || "paper-local";
}

/** True for a broker mode that trades real money. */
export function isRealMoneyBrokerMode(mode) {
  return REAL_MONEY_BROKER_MODES.includes(text(mode));
}

/**
 * True for a broker adapter bound to a real-money account (`ibkr-live`, `bybit-live`,
 * or any adapter that reports `tradingMode: "live"`).
 *
 * @param {object|null|undefined} broker
 */
export function isRealMoneyBroker(broker) {
  if (!broker) return false;
  if (text(broker.tradingMode) === "live") return true;
  return isRealMoneyBrokerMode(broker.kind);
}

/**
 * Which held positions the agent may sell. A local paper ledger only ever holds
 * agent fills, so it is `all`. Every broker account defaults to `agent`.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [brokerKind]
 * @returns {"agent"|"all"}
 */
export function resolvePositionScope(env = process.env, brokerKind = "") {
  const kind = text(brokerKind) || brokerModeOf(env);
  if (kind === "paper-local" || kind === "paper" || kind === "paper-db") return "all";
  const asked = text(env.AGENT_POSITION_SCOPE);
  return asked === "all" ? "all" : "agent";
}

function ibkrModeChecks(env, mode, reasons) {
  const ibkrTradingMode = text(env.IBKR_TRADING_MODE) || "paper";
  if (mode === "ibkr-live" && ibkrTradingMode !== "live")
    reasons.push("ibkr_trading_mode_not_live");
  if (mode !== "ibkr-live" && mode.startsWith("ibkr") && ibkrTradingMode === "live") {
    reasons.push("ibkr_trading_mode_live_without_live_broker");
  }
  if (mode === "ibkr-live") {
    const account = String(env.IBKR_ACCOUNT_ID || "")
      .trim()
      .toUpperCase();
    if (!account) reasons.push("ibkr_account_missing");
    else if (account.startsWith("DU") || account.startsWith("DF")) {
      reasons.push("ibkr_account_is_paper");
    }
  }
}

function bybitModeChecks(env, mode, reasons) {
  if (mode !== "bybit-live") return;
  const bybitMode = text(env.BYBIT_TRADING_MODE);
  if (bybitMode && bybitMode !== "live") reasons.push("bybit_trading_mode_not_live");
}

function brakeChecks(env, reasons) {
  const limits = resolveRiskLimitsFromEnv(env);
  if (!(limits.maxOpenPositions > 0)) reasons.push("brake_max_open_positions_unset");
  if (!(limits.maxDailyLossUsd > 0 || limits.maxDailyLossPct > 0))
    reasons.push("brake_max_daily_loss_unset");
  if (!(limits.maxDrawdownPct > 0)) reasons.push("brake_max_drawdown_unset");
  if (limits.requireStopLoss !== true) reasons.push("brake_require_stop_loss_off");
  return limits;
}

/**
 * The one switch for real money. Real orders need every env value below to agree;
 * any disagreement leaves research running and refuses every real order.
 *
 * - `AGENT_BROKER_MODE` is `ibkr-live` (or `bybit-live`)
 * - `AGENT_ALLOW_ORDER_PLACEMENT=true`
 * - IBKR: `IBKR_TRADING_MODE=live` and a non-paper `IBKR_ACCOUNT_ID`
 * - Brakes: max open positions, max daily loss, max drawdown, and a required stop-loss
 * - `AGENT_POSITION_SCOPE` is not `all` (the agent never sells holdings it did not buy)
 *
 * A paper mode is never real money; it is still checked for a stray `IBKR_TRADING_MODE=live`.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ brokerMode: string, realMoney: boolean, ordersRequested: boolean, armed: boolean, reasons: string[], positionScope: "agent"|"all" }}
 */
export function evaluateLiveTradingGate(env = process.env) {
  const brokerMode = brokerModeOf(env);
  const realMoney = isRealMoneyBrokerMode(brokerMode);
  const ordersRequested = env.AGENT_ALLOW_ORDER_PLACEMENT === "true";
  const reasons = [];
  ibkrModeChecks(env, brokerMode, reasons);
  bybitModeChecks(env, brokerMode, reasons);
  const positionScope = resolvePositionScope(env, brokerMode);
  if (realMoney) {
    if (!ordersRequested) reasons.push("order_placement_off");
    brakeChecks(env, reasons);
    if (text(env.AGENT_POSITION_SCOPE) === "all") reasons.push("position_scope_all_on_live");
  }
  return {
    brokerMode,
    realMoney,
    ordersRequested,
    armed: ordersRequested && reasons.length === 0,
    reasons,
    positionScope,
  };
}

/**
 * Throws `LIVE_TRADING_NOT_ARMED` unless the env arms real orders right now.
 * Read at every call, so an env change takes effect without a code change.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @param {string} [action]
 */
export function assertLiveOrderArmed(env = process.env, action = "placeOrder") {
  const gate = evaluateLiveTradingGate(env);
  if (gate.armed) return gate;
  const err = new Error(
    `Real-money ${action} refused: live trading is not armed (${gate.reasons.join(", ") || "order_placement_off"}).`
  );
  err.code = "LIVE_TRADING_NOT_ARMED";
  err.reasons = gate.reasons;
  throw err;
}

const GUARDED_ORDER_METHODS = Object.freeze(["placeOrder", "cancelOrder", "modifyStopOrder"]);

/**
 * Wrap a real-money adapter so every order write re-checks the env gate first.
 * Reads (positions, orders, fills, quotes) are untouched.
 *
 * @param {object} adapter
 * @param {NodeJS.ProcessEnv} env
 */
export function guardRealMoneyAdapter(adapter, env = process.env) {
  if (!adapter || !isRealMoneyBroker(adapter)) return adapter;
  for (const method of GUARDED_ORDER_METHODS) {
    if (typeof adapter[method] !== "function") continue;
    const inner = adapter[method].bind(adapter);
    adapter[method] = async (...args) => {
      assertLiveOrderArmed(env, method);
      return inner(...args);
    };
  }
  adapter.realMoney = true;
  return adapter;
}
