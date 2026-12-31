import logger from "@buydy/se-logger";
import { classifyListeners, readListeningSockets } from "../shared/listeningSockets.js";
import {
  isPersistedTimeActive,
  persistIbkrPenaltyBox,
  readPersistedIbkrSafetyState,
  resolveIbkrSafetyStatePath,
} from "../safety/safetyStateFile.js";
import { buildIbkrGatewayLoginUrl, normalizeGatewayUrl } from "./gatewayConfig.js";
import { EMPTY_JSON_POST, fetchIbkrGatewayJson } from "./gatewayJson.js";
import { checkJavaRuntime } from "./javaRuntime.js";

/** Listener rows on `port` ([] when none), or null when the system tool cannot tell. */
function listLoopbackListeners(port) {
  try {
    return classifyListeners(readListeningSockets(port), port).listeners;
  } catch (error) {
    logger.warn("[ibkr:gateway] could not read listening ports", {
      action: "gatewayListenerReadFailed",
      reason: "socket_check_unavailable",
      port,
      error: error?.message || String(error),
    });
    return null;
  }
}

function rateLimitedStatus(base, penaltyUntil, authMessage) {
  return {
    running: true,
    gatewayUrl: base.gatewayUrl,
    authenticated: false,
    connected: false,
    competing: false,
    rateLimited: true,
    penaltyUntil,
    listeners: base.listeners,
    java: base.java,
    loginUrl: base.loginUrl,
    apiProbe: { tickleStatus: 429, authStatusHttp: null, authMessage },
    readyForBot: false,
  };
}

/** `/tickle`, plus `/iserver/auth/status` only when a 200 tickle carried no authStatus. */
async function probeGatewayAuth(gatewayUrl, tickle) {
  // Stop immediately on 401/403 or when tickle already returned iserver.authStatus — never double-probe.
  let authStatus = { status: null, body: null };
  if (
    tickle.status === 200 &&
    !(tickle.body && typeof tickle.body === "object" && tickle.body.iserver?.authStatus)
  ) {
    authStatus = await fetchIbkrGatewayJson(gatewayUrl, "/iserver/auth/status", EMPTY_JSON_POST);
  }
  const iserver = tickle.body?.iserver?.authStatus || authStatus.body || {};
  return {
    authStatus,
    iserver,
    authenticated: Boolean(iserver.authenticated),
    connected: Boolean(iserver.connected ?? tickle.body?.connected),
    competing: Boolean(iserver.competing),
  };
}

/**
 * Checks loopback gateway listener and brokerage auth via `/tickle` + `/iserver/auth/status`.
 *
 * @param {{ gatewayUrl?: string, installDir?: string }} [options]
 */
export async function checkIbkrGatewayStatus(options = {}) {
  const gatewayUrl = normalizeGatewayUrl(options.gatewayUrl);
  const port = new URL(gatewayUrl).port || "5055";
  const rows = listLoopbackListeners(port);
  const listeners = rows || [];
  const javaCheck = checkJavaRuntime({ installDir: options.installDir });
  const loginUrl = buildIbkrGatewayLoginUrl(gatewayUrl);

  if (listeners.length === 0) {
    return {
      running: false,
      gatewayUrl,
      authenticated: false,
      connected: false,
      listeners: [],
      portCheckFailed: rows === null,
      java: javaCheck,
      loginUrl,
    };
  }

  const base = { gatewayUrl, listeners, java: javaCheck, loginUrl };
  const safetyPath = resolveIbkrSafetyStatePath(options.stateFilePath);
  const persisted = readPersistedIbkrSafetyState(safetyPath);
  if (isPersistedTimeActive(persisted.penaltyUntil, Date.now())) {
    return rateLimitedStatus(
      base,
      persisted.penaltyUntil,
      `Rate-limit cooldown active until ${persisted.penaltyUntil}`
    );
  }

  const tickle = await fetchIbkrGatewayJson(gatewayUrl, "/tickle", EMPTY_JSON_POST);
  if (tickle.status === 429) {
    const { untilIso } = persistIbkrPenaltyBox(safetyPath, "/tickle", Date.now());
    return rateLimitedStatus(
      base,
      untilIso,
      `Rate-limit penalty box triggered; cooling down until ${untilIso}`
    );
  }

  const probe = await probeGatewayAuth(gatewayUrl, tickle);
  return {
    running: true,
    gatewayUrl,
    authenticated: probe.authenticated,
    connected: probe.connected,
    competing: probe.competing,
    listeners,
    java: javaCheck,
    loginUrl,
    apiProbe: {
      tickleStatus: tickle.status,
      authStatusHttp: probe.authStatus.status,
      authMessage: probe.iserver.message || probe.iserver.fail || null,
    },
    readyForBot: probe.authenticated && probe.connected && !probe.competing,
  };
}

const LOGIN_STEPS = [
  "Do NOT log in with curl/Postman — IBKR /sso/Authenticator needs browser cookies (SBID, device.info, TABID) set by the login page JavaScript.",
  "Run: yarn ibkr:trust-cert (once) then yarn ibkr:login — use https://localhost:5055 in Chrome/Safari and accept/trust the certificate.",
  "Log in with Paper Trading username + Paper password only (Client Portal → Settings → Paper Trading Account). Reset paper password if unsure.",
  'In DevTools Network, POST /sso/Authenticator should NOT return {"error":"ERROR"} on INIT — if it does, reset paper password or fix username.',
  'Success page text: "Client login succeeds". Then: yarn ibkr:status → readyForBot true.',
  "Then: yarn agent:health and yarn agent:trader",
];

const COMPETING_STEPS = [
  "Log out of IBKR on TWS, mobile, and Client Portal (use Log Out, not just closing the app).",
  "Restart gateway: yarn ibkr:stop && yarn ibkr:start",
  "Log in again: yarn ibkr:login",
];

function diagnoseIssue(status) {
  const http = status.apiProbe?.tickleStatus || status.apiProbe?.authStatusHttp;
  if (status.competing) return "COMPETING_SESSION";
  return http === 403 ? "NO_SSO_SESSION" : "NOT_AUTHENTICATED";
}

/**
 * Human-oriented diagnosis when the bot cannot reach IBKR (401/403 on API).
 *
 * @param {{ gatewayUrl?: string, installDir?: string }} [options]
 */
export async function diagnoseIbkrGatewayConnection(options = {}) {
  const status = await checkIbkrGatewayStatus(options);

  if (!status.running) {
    return {
      ...status,
      issue: "GATEWAY_NOT_RUNNING",
      summary: "IBKR Client Portal Gateway is not listening on loopback.",
      steps: ["Run: yarn ibkr:start", "Then: yarn ibkr:login (opens browser login page)"],
    };
  }

  const steps = [];
  if (status.competing) steps.push(...COMPETING_STEPS);
  if (!status.authenticated || !status.connected) steps.push(...LOGIN_STEPS);

  if (status.readyForBot) {
    return {
      ...status,
      issue: "OK",
      summary: "Gateway session is authenticated; the bot can call IBKR API.",
      steps: ["Run yarn agent:trader or yarn agent:chat -- --broker=ibkr-paper"],
    };
  }

  const issue = diagnoseIssue(status);
  return {
    ...status,
    issue,
    summary:
      issue === "NO_SSO_SESSION"
        ? "Gateway is up but you are not logged in (API returns Access Denied until browser SSO succeeds)."
        : "Gateway is up but brokerage session is not ready for API trading calls.",
    steps,
  };
}
