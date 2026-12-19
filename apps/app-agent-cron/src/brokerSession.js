import { maintainIbkrBrokerageSession } from "@buydy/se-ibkr";
import { sessionAlive } from "./traderGuards.js";

/**
 * The one session the cycle, the order gate, and the prompt halt line read.
 *
 * @param {{ ready?: boolean, reason?: string, broker?: string }} fields
 */
export function createBrokerSession(fields = {}) {
  const state = {
    ready: fields.ready === true,
    reason: fields.reason || (fields.ready ? "ok" : "down"),
    broker: fields.broker || "paper",
  };
  return {
    get ready() {
      return state.ready;
    },
    set ready(value) {
      state.ready = value === true;
    },
    get reason() {
      return state.reason;
    },
    set reason(value) {
      state.reason = value || "down";
    },
    get broker() {
      return state.broker;
    },
    get ibkr() {
      return state.broker === "ibkr" ? state.ready : true;
    },
    set ibkr(value) {
      if (state.broker === "ibkr") state.ready = value === true;
    },
  };
}

/**
 * Scheduler view of a gateway maintain result. `sessionAlive` is the only check.
 *
 * @param {object|null} status
 */
export function verdictFromGateway(status) {
  const ready = sessionAlive(status);
  return {
    ready,
    reason: status?.reason || (ready ? "ok" : "down"),
  };
}

/**
 * Bybit's status is shaped into the same gateway fields, then judged once.
 *
 * @param {object|null} status
 */
export function verdictFromBybit(status) {
  const readyForBot = Boolean(status?.authenticated) && status?.connected !== false;
  return verdictFromGateway({
    readyForBot,
    competing: status?.competing === true,
    reason: readyForBot ? "ok" : "bybit_down",
  });
}

/**
 * @param {{ business?: Function }} logger
 * @param {object|null} status
 */
function logIbkrVerdict(logger, status) {
  if (!status) return;
  logger?.business?.("[app-agent-cron] ibkr-session-ensure", {
    readyForBot: status.readyForBot === true,
    recovered: status.recovered === true,
    sessionLost: status.sessionLost === true,
    reason: status.reason || null,
    autoLogin: false,
  });
  if (status.reason === "rate_limited_penalty_box" || status.rateLimited === true) {
    logger?.business?.("[app-agent-cron] ibkr-rate-limit-cooldown", {
      tickleStatus: status.tickleStatus || status.apiProbe?.tickleStatus || 429,
      penaltyUntil: status.penaltyUntil || null,
      ordersRefused: true,
    });
    return;
  }
  if (status.reason === "tickle_401" || status.sessionLost === true) {
    logger?.business?.("[app-agent-cron] ibkr-tickle-401", {
      tickleStatus: status.tickleStatus || status.apiProbe?.tickleStatus || 401,
      reason: "no_sso_session",
      ordersRefused: true,
    });
    return;
  }
  if (status.reason === "competing" || status.competing === true) {
    logger?.business?.("[app-agent-cron] ibkr-competing-session", {
      reason: "other_platform_active",
      ordersRefused: true,
    });
  }
}

/**
 * One opening read. IBKR calls maintain once. A later tickle is not asked.
 *
 * @param {{
 *   broker: object,
 *   brokerKind: string,
 *   env: NodeJS.ProcessEnv,
 *   logger?: { business?: Function },
 *   onAuthenticated?: () => void,
 *   requestRecover?: () => Promise<void>|void,
 *   maintain?: typeof maintainIbkrBrokerageSession,
 * }} input
 */
export async function openBrokerSession(input) {
  const brokerKind = String(input.brokerKind || "");
  const brokerIsIbkr = brokerKind.startsWith("ibkr-");
  const brokerIsBybit = brokerKind.startsWith("bybit-") && brokerKind !== "bybit-paper";
  if (brokerIsIbkr) {
    const maintain = input.maintain || maintainIbkrBrokerageSession;
    const maintained = await maintain({
      gatewayUrl: input.env?.IBKR_GATEWAY_URL,
      skipIfRecentlyActive: false,
    }).catch((err) => {
      input.logger?.business?.("[app-agent-cron] ibkr-session-ensure-warn", {
        error: err?.message || String(err),
      });
      return null;
    });
    logIbkrVerdict(input.logger, maintained);
    const verdict = verdictFromGateway(maintained);
    if (maintained && verdict.ready) input.onAuthenticated?.();
    else if (maintained) await input.requestRecover?.();
    return createBrokerSession({ ...verdict, broker: "ibkr" });
  }
  if (brokerIsBybit && typeof input.broker?.getSessionStatus === "function") {
    const status = await input.broker.getSessionStatus().catch(() => null);
    return createBrokerSession({
      ...verdictFromBybit(status),
      broker: "bybit",
    });
  }
  return createBrokerSession({
    ready: true,
    reason: "paper_local",
    broker: "paper",
  });
}
