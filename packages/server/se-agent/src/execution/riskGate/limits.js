import {
  resolveEntryLimitsFromEnv,
  resolveStrategySettingsFromEnv,
} from "../../decisions/entryDefaults.js";

export const DEFAULT_LIMITS = Object.freeze({
  /** Above a 5% tranche on books up to about $3M. The tranche and deploy target bind first. */
  maxNotionalUsd: 150_000,
  maxPositionWeightPct: 10,
  maxLimitPriceSlippagePct: 5,
  requireStopLoss: false,
  requireThesis: false,
  reservedCashPct: 13.75,
  maxDeployedPct: 86.25,
  firstAddPct: 5,
  maxOpenPositions: 0,
  maxDailyLossUsd: 0,
  /** Percent of the day-start equity. Works beside the USD limit; the first one reached halts. */
  maxDailyLossPct: 0,
  maxDrawdownPct: 0,
  allowedSides: Object.freeze(["BUY", "SELL"]),
  allowedOrderTypes: Object.freeze(["LMT"]),
});

const positive = (n) => n > 0;

/**
 * Numeric env limits, in output order. A value that is not finite or fails
 * `valid` falls back to DEFAULT_LIMITS.
 */
const NUMERIC_ENV_LIMITS = Object.freeze([
  {
    key: "maxNotionalUsd",
    env: "AGENT_RISK_MAX_NOTIONAL_USD",
    valid: positive,
  },
  {
    key: "maxPositionWeightPct",
    env: "AGENT_RISK_MAX_POSITION_WEIGHT_PCT",
    valid: positive,
  },
  {
    key: "maxLimitPriceSlippagePct",
    env: "AGENT_RISK_MAX_SLIPPAGE_PCT",
    valid: positive,
  },
  {
    key: "reservedCashPct",
    env: "AGENT_RISK_RESERVED_CASH_PCT",
    valid: (n) => n >= 0 && n < 100,
  },
  {
    key: "maxDeployedPct",
    env: "AGENT_RISK_MAX_DEPLOYED_PCT",
    valid: (n) => n > 0 && n <= 100,
  },
  {
    key: "firstAddPct",
    env: "AGENT_RISK_FIRST_ADD_PCT",
    valid: (n) => n > 0 && n <= 20,
  },
  {
    key: "maxOpenPositions",
    env: "AGENT_RISK_MAX_OPEN_POSITIONS",
    valid: positive,
    transform: Math.floor,
  },
  {
    key: "maxDailyLossUsd",
    env: "AGENT_RISK_MAX_DAILY_LOSS_USD",
    valid: positive,
  },
  {
    key: "maxDailyLossPct",
    env: "AGENT_RISK_MAX_DAILY_LOSS_PCT",
    valid: (n) => n > 0 && n <= 100,
  },
  {
    key: "maxDrawdownPct",
    env: "AGENT_RISK_MAX_DRAWDOWN_PCT",
    valid: positive,
  },
]);

/** Optional upper-cased symbol/exchange lists; the key is omitted when unset or empty. */
const LIST_ENV_LIMITS = Object.freeze([
  { key: "allowedExchanges", env: "AGENT_RISK_ALLOWED_EXCHANGES" },
  { key: "allowedSymbols", env: "AGENT_RISK_ALLOWED_SYMBOLS" },
  { key: "blockedSymbols", env: "AGENT_RISK_BLOCKED_SYMBOLS" },
]);

function parseCsvList(raw) {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const list = raw
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
}

function readNumericLimit(env, { key, env: name, valid, transform }) {
  const value = Number(env[name]);
  if (!Number.isFinite(value) || !valid(value)) return DEFAULT_LIMITS[key];
  return transform ? transform(value) : value;
}

/**
 * Resolve deterministic risk limits from environment variables.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function resolveRiskLimitsFromEnv(env = process.env) {
  const limits = {};
  for (const spec of NUMERIC_ENV_LIMITS) limits[spec.key] = readNumericLimit(env, spec);
  limits.requireStopLoss = env.AGENT_RISK_REQUIRE_STOP_LOSS === "true";
  limits.requireThesis = env.AGENT_RISK_REQUIRE_THESIS === "true";
  limits.requireSessionOpen = env.AGENT_RISK_REQUIRE_SESSION_OPEN !== "false";
  Object.assign(limits, resolveEntryLimitsFromEnv(env));
  limits.strategy = resolveStrategySettingsFromEnv(env);
  for (const { key, env: name } of LIST_ENV_LIMITS) {
    const list = parseCsvList(env[name]);
    if (list) limits[key] = list;
  }
  return limits;
}
