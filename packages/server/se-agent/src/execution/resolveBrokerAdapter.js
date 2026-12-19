import { createBybitBrokerAdapter } from "@buydy/se-bybit";
import { createIbkrBrokerAdapter } from "@buydy/se-ibkr";
import { LOCAL_OWNER_USER_ID } from "../context/agentExecutionContext.js";
import { createPaperBrokerAdapter } from "./createPaperBrokerAdapter.js";
import { guardRealMoneyAdapter } from "./liveTradingGate.js";
import { evaluateOrderRisk, resolveRiskLimitsFromEnv } from "./riskGate.js";

/**
 * Backwards-compatible wrapper around unified `createPaperBrokerAdapter` for local file/memory mode.
 *
 * @param {{ userId?: string, ledgerFilePath?: string, startingCashUsd?: number, riskLimits?: object }} [options]
 */
export function createLocalFilePaperBrokerAdapter(options = {}) {
  return createPaperBrokerAdapter({
    ...options,
    store: options.ledgerFilePath ? "file" : "memory",
  });
}

/**
 * Factory to resolve the right tenant-scoped `BrokerAdapter` puzzle piece from config/env/context.
 *
 * Modes:
 * - `"paper"` / `"paper-local"`: Local JSON/memory ledger scoped to `userId`
 * - `"paper-db"`: MongoDB `agent_paper_trades` ledger scoped to `userId`
 * - `"ibkr-paper"`: Local IBKR Client Portal Gateway (`127.0.0.1:5000`) locked to `DU*` paper account
 * - `"ibkr-live"`: Local IBKR Client Portal Gateway locked to a live (non-DU) account
 * - `"bybit-testnet"` / `"bybit-demo"` / `"bybit-live"`: Bybit V5 spot (global 24/7 session)
 *
 * @param {Object} [options]
 * @param {string} [options.brokerMode]
 * @param {string} [options.userId]
 * @param {boolean} [options.requireUserId]
 * @param {string} [options.ledgerFilePath]
 * @param {NodeJS.ProcessEnv} [options.env]
 * @param {Object} [options.riskLimits]
 * @param {typeof fetch} [options.fetchFn]
 */
export function resolveBrokerAdapter(options = {}) {
  const env = options.env || process.env;
  const mode = String(options.brokerMode || env.AGENT_BROKER_MODE || "paper-local")
    .trim()
    .toLowerCase();
  const riskLimits = {
    ...resolveRiskLimitsFromEnv(env),
    ...(options.riskLimits || {}),
  };
  const ownerUserId = options.userId || LOCAL_OWNER_USER_ID;

  if (mode === "bybit-paper") {
    const ledgerFilePath = options.ledgerFilePath || env.AGENT_PAPER_LEDGER_FILE || null;
    const paper = createPaperBrokerAdapter({
      userId: options.userId,
      requireUserId: options.requireUserId,
      store: ledgerFilePath ? "file" : "memory",
      ledgerFilePath,
      startingCashUsd: Number(env.AGENT_PAPER_STARTING_CASH_USD) || 100_000,
      riskLimits,
    });
    const placeOrder = paper.placeOrder.bind(paper);
    return Object.assign(paper, {
      kind: "bybit-paper",
      tradingMode: "paper",
      async placeOrder(order) {
        const fill = await placeOrder(order);
        return { ...fill, broker: "bybit-paper" };
      },
    });
  }

  if (
    mode === "bybit" ||
    mode === "bybit-testnet" ||
    mode === "bybit-demo" ||
    mode === "bybit-live"
  ) {
    const tradingMode = mode === "bybit-live" ? "live" : mode === "bybit-demo" ? "demo" : "testnet";
    const adapter = createBybitBrokerAdapter({
      env,
      ownerUserId,
      tradingMode,
      evaluateRisk: evaluateOrderRisk,
      riskLimits,
      fetchFn: options.fetchFn,
    });
    return tradingMode === "live" ? guardRealMoneyAdapter(adapter, env) : adapter;
  }

  if (mode === "ibkr" || mode === "ibkr-paper" || mode === "ibkr-live") {
    const tradingMode = mode === "ibkr-live" ? "live" : "paper";
    const adapter = createIbkrBrokerAdapter({
      env,
      ownerUserId,
      tradingMode,
      evaluateRisk: evaluateOrderRisk,
      riskLimits,
      fetchFn: options.fetchFn,
      onUnauthorized: options.onUnauthorized,
    });
    // Real money: every order write re-reads the env gate (`liveTradingGate.js`).
    return tradingMode === "live" ? guardRealMoneyAdapter(adapter, env) : adapter;
  }

  if (mode === "paper-db") {
    return createPaperBrokerAdapter({
      userId: options.userId,
      requireUserId: options.requireUserId,
      store: "mongo",
      startingCashUsd: Number(env.AGENT_PAPER_STARTING_CASH_USD) || 100_000,
      riskLimits,
    });
  }

  const ledgerFilePath = options.ledgerFilePath || env.AGENT_PAPER_LEDGER_FILE || null;
  return createPaperBrokerAdapter({
    userId: options.userId,
    requireUserId: options.requireUserId,
    store: ledgerFilePath ? "file" : "memory",
    ledgerFilePath,
    startingCashUsd: Number(env.AGENT_PAPER_STARTING_CASH_USD) || 100_000,
    riskLimits,
  });
}
