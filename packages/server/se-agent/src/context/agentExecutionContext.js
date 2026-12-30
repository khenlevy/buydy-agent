import { getAuthPrincipal } from "@buydy/se-request-context";
import { resolveRiskLimitsFromEnv } from "../execution/riskGate.js";

/**
 * Mongo owner id of the local trading agent's rows (theses, journal, memory, research cases).
 * A live binding: the agent's boot sets it once from its profile (@buydy/se-agent-profile), so
 * sim and paper never read or write the live agent's rows. Default and live: "local-owner".
 */
export let LOCAL_OWNER_USER_ID = "local-owner";

/** Called once at boot by the trader, before any store is touched. */
export function setLocalOwnerUserId(id) {
  const next = typeof id === "string" ? id.trim() : "";
  if (!next) throw new Error("setLocalOwnerUserId: owner id required");
  LOCAL_OWNER_USER_ID = next;
  return next;
}

const DEFAULT_QUOTAS_BY_ROLE = Object.freeze({
  admin: Object.freeze({
    maxIterations: 12,
    maxToolCallsPerRun: 24,
    maxTokensPerRun: 64_000,
  }),
  "system-scheduler": Object.freeze({
    maxIterations: 24,
    maxToolCallsPerRun: 31,
    maxTokensPerRun: 211_200,
  }),
  analyst: Object.freeze({
    maxIterations: 6,
    maxToolCallsPerRun: 12,
    maxTokensPerRun: 24_000,
  }),
});

/**
 * Clamp user-requested risk limits so they can be STRICTER than the platform ceiling,
 * but never looser.
 *
 * - Numeric ceilings (`maxNotionalUsd`, `maxPositionWeightPct`, `maxLimitPriceSlippagePct`) take `Math.min`.
 * - Boolean safety flags (`requireStopLoss`, `requireThesis`) take logical OR (`ceiling || user`).
 * - Allowlists (`allowedExchanges`, `allowedSymbols`) take set intersection when both are defined.
 * - Blocklists (`blockedSymbols`) take set union.
 *
 * @param {Object} [userLimits]
 * @param {Object} [platformCeiling]
 */
export function clampUserRiskLimitsToCeiling(userLimits = {}, platformCeiling = {}) {
  const ceiling = { ...resolveRiskLimitsFromEnv(), ...platformCeiling };
  const user = userLimits && typeof userLimits === "object" ? userLimits : {};

  function minPositive(userVal, ceilingVal) {
    const u = Number(userVal);
    const c = Number(ceilingVal);
    if (Number.isFinite(u) && u > 0 && Number.isFinite(c) && c > 0) {
      return Math.min(u, c);
    }
    return Number.isFinite(c) && c > 0 ? c : u;
  }

  function intersectUpperLists(listA, listB) {
    const a = Array.isArray(listA) ? listA.map((s) => String(s).toUpperCase()) : null;
    const b = Array.isArray(listB) ? listB.map((s) => String(s).toUpperCase()) : null;
    if (a && b) {
      const setB = new Set(b);
      return Object.freeze(a.filter((item) => setB.has(item)));
    }
    if (a) return Object.freeze(a);
    if (b) return Object.freeze(b);
    return undefined;
  }

  const allowedExchanges = intersectUpperLists(user.allowedExchanges, ceiling.allowedExchanges);
  const allowedSymbols = intersectUpperLists(user.allowedSymbols, ceiling.allowedSymbols);

  const blockedSet = new Set([
    ...(Array.isArray(ceiling.blockedSymbols)
      ? ceiling.blockedSymbols.map((s) => String(s).toUpperCase())
      : []),
    ...(Array.isArray(user.blockedSymbols)
      ? user.blockedSymbols.map((s) => String(s).toUpperCase())
      : []),
  ]);

  function maxNonNeg(userVal, ceilingVal) {
    const u = Number(userVal);
    const c = Number(ceilingVal);
    if (Number.isFinite(u) && u >= 0 && Number.isFinite(c) && c >= 0) {
      return Math.max(u, c);
    }
    return Number.isFinite(c) && c >= 0 ? c : u;
  }

  return Object.freeze({
    maxNotionalUsd: minPositive(user.maxNotionalUsd, ceiling.maxNotionalUsd),
    maxPositionWeightPct: minPositive(user.maxPositionWeightPct, ceiling.maxPositionWeightPct),
    maxLimitPriceSlippagePct: minPositive(
      user.maxLimitPriceSlippagePct,
      ceiling.maxLimitPriceSlippagePct
    ),
    reservedCashPct: maxNonNeg(user.reservedCashPct, ceiling.reservedCashPct),
    maxDeployedPct: minPositive(user.maxDeployedPct, ceiling.maxDeployedPct),
    firstAddPct: minPositive(user.firstAddPct, ceiling.firstAddPct),
    maxOpenPositions:
      Number(ceiling.maxOpenPositions) > 0 || Number(user.maxOpenPositions) > 0
        ? minPositive(user.maxOpenPositions, ceiling.maxOpenPositions)
        : 0,
    maxDailyLossUsd:
      Number(ceiling.maxDailyLossUsd) > 0 || Number(user.maxDailyLossUsd) > 0
        ? minPositive(user.maxDailyLossUsd, ceiling.maxDailyLossUsd)
        : 0,
    maxDailyLossPct:
      Number(ceiling.maxDailyLossPct) > 0 || Number(user.maxDailyLossPct) > 0
        ? minPositive(user.maxDailyLossPct, ceiling.maxDailyLossPct)
        : 0,
    maxDrawdownPct:
      Number(ceiling.maxDrawdownPct) > 0 || Number(user.maxDrawdownPct) > 0
        ? minPositive(user.maxDrawdownPct, ceiling.maxDrawdownPct)
        : 0,
    requireStopLoss: Boolean(ceiling.requireStopLoss || user.requireStopLoss),
    requireThesis: Boolean(ceiling.requireThesis || user.requireThesis),
    requireSessionOpen:
      user.requireSessionOpen === false ? false : ceiling.requireSessionOpen !== false,
    requireEntryDecision:
      ceiling.requireEntryDecision === false ? Boolean(user.requireEntryDecision) : true,
    filingEventDays: maxNonNeg(user.filingEventDays, ceiling.filingEventDays),
    filingUnreachableDays: maxNonNeg(user.filingUnreachableDays, ceiling.filingUnreachableDays),
    maxAdvPct: minPositive(user.maxAdvPct, ceiling.maxAdvPct),
    maxSectorWeightPct: minPositive(user.maxSectorWeightPct, ceiling.maxSectorWeightPct),
    maxCountryWeightPct: minPositive(user.maxCountryWeightPct, ceiling.maxCountryWeightPct),
    haltActive: Boolean(ceiling.haltActive || user.haltActive),
    ...(Number.isFinite(Number(user.accountEquityUsd)) && Number(user.accountEquityUsd) > 0
      ? { accountEquityUsd: Number(user.accountEquityUsd) }
      : {}),
    ...(allowedExchanges ? { allowedExchanges } : {}),
    ...(allowedSymbols ? { allowedSymbols } : {}),
    ...(blockedSet.size > 0 ? { blockedSymbols: Object.freeze([...blockedSet]) } : {}),
  });
}

/**
 * Build an immutable, tenant-isolated `AgentExecutionContext`.
 *
 * Automatically inspects `@buydy/se-request-context` (`getAuthPrincipal()`) when invoked
 * inside an HTTP request, or accepts an explicit `principal` for CLI/scheduler runs.
 *
 * @param {Object} [options]
 * @param {{ sub?: string, email?: string, role?: string, billingActive?: boolean } | null} [options.principal]
 * @param {boolean} [options.requireAuthenticatedUser=false]
 * @param {boolean} [options.allowOrderPlacement=false]
 * @param {Object} [options.userRiskLimits]
 * @param {Object} [options.platformRiskCeiling]
 * @param {Object} [options.traderPolicy]
 * @param {NodeJS.ProcessEnv} [options.env]
 */
export function createAgentExecutionContext(options = {}) {
  const env = options.env || process.env;
  const alsPrincipal = getAuthPrincipal();
  const rawPrincipal = options.principal ?? alsPrincipal ?? null;

  const userId =
    rawPrincipal?.sub && String(rawPrincipal.sub).trim()
      ? String(rawPrincipal.sub).trim()
      : options.requireAuthenticatedUser
        ? ""
        : LOCAL_OWNER_USER_ID;

  if (!userId) {
    const err = new Error(
      "Authenticated Buydy userId (principal.sub) is required for multi-tenant agent execution."
    );
    err.code = "ERR_AGENT_TENANT_REQUIRED";
    err.statusCode = 401;
    throw err;
  }

  const rawRole =
    rawPrincipal?.role || (userId === LOCAL_OWNER_USER_ID ? "system-scheduler" : "analyst");
  const role = rawRole === "admin" || rawRole === "system-scheduler" ? rawRole : "analyst";

  const allowOrderPlacement =
    options.allowOrderPlacement ?? env.AGENT_ALLOW_ORDER_PLACEMENT === "true";
  const canPlaceOrders = Boolean(allowOrderPlacement);

  const permissions = Object.freeze({
    canReadMarketData: true,
    canReadDisclosures: true,
    canPreviewOrders: true,
    canPlaceOrders,
    canPlacePaperOrders: canPlaceOrders,
    canPlaceLiveOrders: canPlaceOrders,
  });

  const baseQuotas = DEFAULT_QUOTAS_BY_ROLE[role] || DEFAULT_QUOTAS_BY_ROLE.analyst;
  const quotas = Object.freeze({
    maxIterations: Math.min(
      Number(options.maxIterations) || baseQuotas.maxIterations,
      baseQuotas.maxIterations
    ),
    maxToolCallsPerRun: Math.min(
      Number(options.maxToolCallsPerRun) || baseQuotas.maxToolCallsPerRun,
      baseQuotas.maxToolCallsPerRun
    ),
    maxTokensPerRun: Math.min(
      Number(options.maxTokensPerRun) || baseQuotas.maxTokensPerRun,
      baseQuotas.maxTokensPerRun
    ),
  });

  const platformCeiling = resolveRiskLimitsFromEnv(env);
  const riskLimits = clampUserRiskLimitsToCeiling(
    options.userRiskLimits,
    options.platformRiskCeiling || platformCeiling
  );

  const traderPolicy =
    options.traderPolicy && typeof options.traderPolicy === "object"
      ? Object.freeze({ ...options.traderPolicy })
      : null;

  return Object.freeze({
    userId,
    email: rawPrincipal?.email || null,
    role,
    isMultiTenantUser: userId !== LOCAL_OWNER_USER_ID,
    permissions,
    quotas,
    riskLimits,
    traderPolicy,
  });
}

/**
 * Verifies that a broker instance belongs to the active `AgentExecutionContext` user.
 * Order placement uses one flag for every broker.
 *
 * @param {Object} broker
 * @param {ReturnType<typeof createAgentExecutionContext>} context
 * @param {{ requirePlacementPermission?: boolean }} [options]
 */
export function assertBrokerTenantAccess(broker, context, options = {}) {
  if (!broker || !context?.userId) {
    const err = new Error("Broker and valid AgentExecutionContext are required");
    err.code = "ERR_BROKER_CONTEXT_MISSING";
    err.statusCode = 403;
    throw err;
  }

  if (broker.ownerUserId && broker.ownerUserId !== context.userId) {
    const err = new Error(
      `Tenant isolation violation: broker owned by "${broker.ownerUserId}" cannot be accessed by user "${context.userId}".`
    );
    err.code = "ERR_BROKER_TENANT_MISMATCH";
    err.statusCode = 403;
    throw err;
  }

  if (options.requirePlacementPermission && !context.permissions.canPlaceOrders) {
    const err = new Error(
      "Permission denied: order placement is disabled for this execution context (preview-only mode)."
    );
    err.code = "ERR_ORDER_PERMISSION_DENIED";
    err.statusCode = 403;
    throw err;
  }
}
