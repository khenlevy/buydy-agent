import {
  AGENT_ACCESS_STATES,
  isAgentPlanId,
} from "@buydy/iso-business-types/agentPlans";
import { joinUrl } from "./providers/agentApiHttp.js";

/** Buydy answers this even for a token whose free months ended (stocks API `/state/access`). */
const ACCESS_PATH = "/api/v1/agent/v1/state/access";
const REUSE_MS = 5 * 60_000;
const ACCESS_STATES = new Set(AGENT_ACCESS_STATES);

function isoOrNull(value) {
  if (typeof value !== "string") return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function usdOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** This month's charge so far for a paying customer, or null. */
function parseMonthSoFar(value) {
  if (!value || !isAgentPlanId(value.planId)) return null;
  return {
    planId: value.planId,
    feeUsd: usdOrNull(value.feeUsd),
    newProfitUsd: usdOrNull(value.newProfitUsd),
    periodEnd: isoOrNull(value.periodEnd),
  };
}

/**
 * Keep only what the agent page shows. Anything else in the answer is dropped.
 *
 * @param {unknown} body
 * @returns {{ access: string, accessStartedAt: string|null, accessEndsAt: string|null, paidThrough: string|null, monthSoFar: null|{ planId: string, feeUsd: number|null, newProfitUsd: number|null, periodEnd: string|null } }|null}
 */
export function parseBuydyAgentAccess(body) {
  const access = body?.access;
  if (!ACCESS_STATES.has(access)) return null;
  return {
    access,
    accessStartedAt: isoOrNull(body.accessStartedAt),
    accessEndsAt: isoOrNull(body.accessEndsAt),
    paidThrough: isoOrNull(body.paidThrough),
    monthSoFar: parseMonthSoFar(body.monthSoFar),
  };
}

/**
 * Ask Buydy when this agent's free months started and end, for the agent page's results and plans.
 * Null without a token or an answer. An answer is reused for 5 minutes, and never for another token.
 *
 * @param {{ fetchFn?: typeof fetch, now?: () => number }} [deps]
 * @returns {(env?: NodeJS.ProcessEnv, timeoutMs?: number) => Promise<ReturnType<typeof parseBuydyAgentAccess>>}
 */
export function createBuydyAgentAccessReader({
  fetchFn = fetch,
  now = Date.now,
} = {}) {
  let last = null;
  return async (env = process.env, timeoutMs = 5000) => {
    const token = String(
      env.STOCKS_AGENT_ACCESS_TOKEN || env.STOCKS_AGENT_SERVICE_TOKEN || "",
    ).trim();
    const baseUrl = String(env.STOCKS_API_URL || "").trim();
    if (!token || !baseUrl) return null;
    if (last?.token === token && now() - last.at < REUSE_MS) return last.access;
    try {
      const res = await fetchFn(joinUrl(baseUrl, ACCESS_PATH), {
        headers: {
          accept: "application/json",
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) return null;
      const access = parseBuydyAgentAccess(await res.json());
      if (access) last = { token, at: now(), access };
      return access;
    } catch {
      // No answer: the page shows results without the free months' dates, and asks again later.
      return null;
    }
  };
}

export const readBuydyAgentAccess = createBuydyAgentAccessReader();
