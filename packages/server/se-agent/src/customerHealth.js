import {
  IBKR_DEFAULT_GATEWAY_URL,
  buildIbkrGatewayLoginUrl,
  ibkrLoopbackFetch,
} from "@buydy/se-ibkr";
import {
  OLLAMA_DEFAULT_BASE_URL,
  OLLAMA_DEFAULT_MODEL,
  resolveOllamaConfig,
} from "@buydy/se-ollama";
import { checkBuydyToken } from "./buydyTokenCheck.js";
import { joinUrl } from "./providers/agentApiHttp.js";

async function probe(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return { reachable: true, ok: res.ok, status: res.status, body: res };
  } catch {
    // A timeout or a refused connection is an unreachable dependency, not a crash.
    return { reachable: false, ok: false, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function gatewayUrl(env) {
  return String(env.IBKR_GATEWAY_URL || IBKR_DEFAULT_GATEWAY_URL).replace(
    /\/+$/,
    "",
  );
}

function gatewayTarget(env) {
  try {
    const url = new URL(gatewayUrl(env));
    return {
      host: url.hostname,
      port: Number(url.port) || 5055,
      url: gatewayUrl(env),
    };
  } catch {
    // A malformed IBKR_GATEWAY_URL falls back to the loopback gateway the customer install uses.
    return { host: "127.0.0.1", port: 5055, url: IBKR_DEFAULT_GATEWAY_URL };
  }
}

/**
 * One call answers both: any reply is a working gateway (an open port alone is not), and the reply
 * says whether IBKR holds a signed-in session.
 */
async function readIbkrGateway(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await ibkrLoopbackFetch(`${url}/v1/api/tickle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: ctrl.signal,
    });
    const body = await res.json();
    const auth = body?.iserver?.authStatus || {};
    return {
      answers: true,
      loggedIn:
        res.status === 200 &&
        auth.authenticated === true &&
        auth.connected === true &&
        auth.competing !== true,
    };
  } catch {
    // No reply: the gateway is down. A reply that is not JSON: it is up and signed out.
    return { answers: Boolean(res), loggedIn: false };
  } finally {
    clearTimeout(timer);
  }
}

/** The address and model the trader itself uses. */
function ollamaTarget(env) {
  try {
    return resolveOllamaConfig(env);
  } catch {
    // A refused remote host: the trader cannot use it either, so only the local default is checked.
    return { baseUrl: OLLAMA_DEFAULT_BASE_URL, model: OLLAMA_DEFAULT_MODEL };
  }
}

/**
 * Shared customer health. Preflight and the local UI read this one result. Every field is asked of
 * the service itself, now: a saved setting or an open port is never reported as working.
 */
export async function readCustomerHealth(env = process.env, timeoutMs = 5000) {
  const api = String(env.STOCKS_API_URL || "").trim();
  const gateway = gatewayTarget(env);
  const ollama = ollamaTarget(env);
  const [apiProbe, ollamaProbe, ibkr, buydyToken] = await Promise.all([
    api ? probe(joinUrl(api, "/api/v1/health"), timeoutMs) : { ok: false },
    probe(`${ollama.baseUrl}/api/tags`, timeoutMs),
    readIbkrGateway(gateway.url, timeoutMs),
    checkBuydyToken(env, timeoutMs),
  ]);
  let ollamaModel = false;
  if (ollamaProbe.ok && ollamaProbe.body) {
    try {
      const payload = await ollamaProbe.body.json();
      const models = Array.isArray(payload?.models) ? payload.models : [];
      ollamaModel = models.some((row) =>
        String(row?.name || row?.model || "").startsWith(ollama.model),
      );
    } catch {
      // Tags that are not JSON mean the model list is unknown, so the model stays absent.
      ollamaModel = false;
    }
  }
  return {
    hostedApi: apiProbe.ok === true,
    buydyToken,
    ollama: ollamaProbe.ok === true,
    ollamaModel,
    ibkrGateway: ibkr.answers,
    ibkrLoggedIn: ibkr.loggedIn,
    ibkrLoginUrl: buildIbkrGatewayLoginUrl(gateway.url),
    model: ollama.model,
  };
}
