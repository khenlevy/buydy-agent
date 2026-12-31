import { joinUrl } from "./providers/agentApiHttp.js";

/** What Buydy says about the saved agent token. `unknown`: Buydy did not give an answer. */
export const BUYDY_TOKEN = Object.freeze({
  missing: "missing",
  valid: "valid",
  refused: "refused",
  expired: "expired",
  unknown: "unknown",
});

/** The smallest read the trader itself makes with the token. */
const CHECK_PATH = "/api/v1/agent/v1/state/journal/theses?limit=1";
const REUSE_MS = 15_000;

/** The trader cannot work with the token, and a new sign-in is what replaces it. */
export function buydyLoginNeeded(state) {
  return (
    state === BUYDY_TOKEN.missing ||
    state === BUYDY_TOKEN.refused ||
    state === BUYDY_TOKEN.expired
  );
}

async function askBuydy(baseUrl, token, timeoutMs, fetchFn) {
  try {
    const res = await fetchFn(joinUrl(baseUrl, CHECK_PATH), {
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (res.ok) return BUYDY_TOKEN.valid;
    if (res.status !== 401) return BUYDY_TOKEN.unknown;
    return text.includes("agent_token_expired")
      ? BUYDY_TOKEN.expired
      : BUYDY_TOKEN.refused;
  } catch {
    // No answer says nothing about the token.
    return BUYDY_TOKEN.unknown;
  }
}

/**
 * Ask Buydy whether the saved token works. A saved token can be revoked at any time, so having one
 * is not proof (2026-12-31: every light was green while each cycle failed on a revoked token).
 * An answer is reused for 15 seconds, and never for another token.
 *
 * @param {{ fetchFn?: typeof fetch, now?: () => number }} [deps]
 * @returns {(env?: NodeJS.ProcessEnv, timeoutMs?: number) => Promise<string>} a BUYDY_TOKEN value
 */
export function createBuydyTokenCheck({
  fetchFn = fetch,
  now = Date.now,
} = {}) {
  let last = null;
  return (env = process.env, timeoutMs = 5000) => {
    const token = String(
      env.STOCKS_AGENT_ACCESS_TOKEN || env.STOCKS_AGENT_SERVICE_TOKEN || "",
    ).trim();
    if (!token) return Promise.resolve(BUYDY_TOKEN.missing);
    const baseUrl = String(env.STOCKS_API_URL || "").trim();
    if (!baseUrl) return Promise.resolve(BUYDY_TOKEN.unknown);
    if (last?.token === token && now() - last.at < REUSE_MS) return last.state;
    last = {
      token,
      at: now(),
      state: askBuydy(baseUrl, token, timeoutMs, fetchFn),
    };
    return last.state;
  };
}

export const checkBuydyToken = createBuydyTokenCheck();
