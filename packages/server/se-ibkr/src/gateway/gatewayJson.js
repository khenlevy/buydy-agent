import { ibkrLoopbackFetch } from "../loopbackFetch.js";

const GATEWAY_JSON_TIMEOUT_MS = 8000;

/** Fixed placeholder `ssoExpires` the gateway reports when no SSO cookie is really live. */
export const IBKR_PLACEHOLDER_SSO_EXPIRES_MS = 3_600_000;

/** Request init for keepalive/status POSTs (empty JSON body). */
export const EMPTY_JSON_POST = Object.freeze({ method: "POST", body: "{}" });

let gatewayFetchOverride = null;

/** @param {((gatewayUrl: string, apiPath: string, init?: object) => Promise<{ok:boolean,status:number,body:object|null}>)|null} fn */
export function setIbkrGatewayFetchForTests(fn) {
  gatewayFetchOverride = typeof fn === "function" ? fn : null;
}

export function resetIbkrGatewayFetchForTests() {
  gatewayFetchOverride = null;
}

/**
 * One loopback JSON call to the gateway. Never throws on HTTP status; returns
 * `{ ok, status, body }` (network errors and the 8s timeout still reject).
 */
export async function fetchIbkrGatewayJson(gatewayUrl, apiPath, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GATEWAY_JSON_TIMEOUT_MS);
  try {
    const resp = await ibkrLoopbackFetch(`${gatewayUrl}/v1/api${apiPath}`, {
      ...init,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": "Buydy-Local-Agent/1.0",
        ...(init.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await resp.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // Non-JSON gateway pages are kept as a short raw excerpt.
      body = { raw: text.slice(0, 200) };
    }
    return { ok: resp.ok, status: resp.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/** `options.fetchGatewayJson`, else the test override, else the real loopback fetch. */
export function resolveGatewayFetch(options = {}) {
  const custom = options.fetchGatewayJson || gatewayFetchOverride;
  return custom || ((url, apiPath, init) => fetchIbkrGatewayJson(url, apiPath, init));
}

/** Flatten a `/tickle` response into status, brokerage flags, SSO expiry and message. */
export function readTickle(tickle) {
  const body = tickle?.body && typeof tickle.body === "object" ? tickle.body : {};
  const auth = body.iserver?.authStatus || {};
  const ssoExpires = Number(body.ssoExpires);
  const hasBrokerageNode = Boolean(auth.connected || auth.MAC || auth.serverInfo);
  return {
    tickleStatus: tickle?.status ?? null,
    authenticated: Boolean(auth.authenticated),
    connected: Boolean(auth.connected),
    competing: Boolean(auth.competing),
    hasBrokerageNode,
    ssoExpires: Number.isFinite(ssoExpires) ? ssoExpires : null,
    authMessage: auth.message || auth.fail || body.error || null,
  };
}

/** HTTP 200 tickle with an authenticated, connected, non-competing brokerage session. */
export function isTickleReady(read) {
  return read.tickleStatus === 200 && read.authenticated && read.connected && !read.competing;
}

/** A real SSO cookie countdown (not absent, zero, or the placeholder value). */
export function hasLiveSsoCookie(ssoExpires) {
  return ssoExpires != null && ssoExpires > 0 && ssoExpires !== IBKR_PLACEHOLDER_SSO_EXPIRES_MS;
}
