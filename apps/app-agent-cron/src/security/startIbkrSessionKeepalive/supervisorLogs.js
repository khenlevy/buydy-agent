// Supervisor log lines: per-tick self-heal + business tick, reason-change line, and deduped warn.

import { logIbkrSelfHealStep } from "@buydy/se-ibkr";

/** Every tick: the se-ibkr self-heal step and the business tick line. */
export function logSupervisorTick(log, { status, validity, reason, state }) {
  logIbkrSelfHealStep("supervisor_tick", {
    readyForBot: status.readyForBot === true,
    reason,
    recovered: status.recovered === true,
    sessionLost: validity.phase === "sso_dead",
    consecutiveFailures: state.consecutiveFailures,
    degraded: state.degraded,
    ssoExpiresAt: validity.ssoExpiresAt,
    ordersAllowed: validity.ordersAllowed,
  });
  log?.business?.("[app-agent-cron] ibkr-session-supervisor-tick", {
    readyForBot: validity.ordersAllowed === true,
    phase: validity.phase,
    ssoExpiresAt: validity.ssoExpiresAt,
    ssoExpiresMs: validity.ssoExpiresMs,
    ordersAllowed: validity.ordersAllowed,
    tickleStatus: validity.tickleStatus,
    recovered: status.recovered === true,
    consecutiveFailures: state.consecutiveFailures,
    autoLogin: false,
  });
}

/** The full status line, only when `reason` differs from the last logged reason. */
export function logSupervisorReasonChange(log, { status, reason, state }) {
  if (reason === state.lastLoggedReason) return;
  state.lastLoggedReason = reason;
  log?.business?.("[app-agent-cron] ibkr-session-supervisor", {
    readyForBot: status.readyForBot === true,
    degraded: state.degraded,
    reason,
    recovered: status.recovered === true,
    sessionLost: status.sessionLost === true,
    competing: status.competing === true,
    rateLimited: status.rateLimited === true,
    penaltyUntil: status.penaltyUntil || null,
    tickleStatus: status.apiProbe?.tickleStatus || status.tickleStatus || null,
    consecutiveFailures: state.consecutiveFailures,
    autoLogin: false,
  });
}

/** A thrown tick, only when its message differs from the last logged reason. */
export function logSupervisorWarn(log, error, state) {
  const message = error?.message || String(error);
  if (message === state.lastLoggedReason) return;
  state.lastLoggedReason = message;
  log?.business?.("[app-agent-cron] ibkr-session-supervisor-warn", {
    error: message,
    autoLogin: false,
  });
}
