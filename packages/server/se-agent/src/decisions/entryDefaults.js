import logger from "@buydy/se-logger";

export const STRATEGY_MODES = Object.freeze(["off", "shadow", "enforce"]);

const STRATEGY_DEFAULTS = Object.freeze({
  minSharedRounds: 12,
  // The bank (board) ranks by quality and ignores the clock, so it needs room for names on
  // every time zone. Only the top `buyZone` of each pool may be bought.
  stockSeats: 24,
  etfSeats: 12,
  buyZone: 8,
  benchMarginRounds: 2,
  benchDays: 5,
  // A second buy on one exchange in a day goes only to a top-ranked bank seat.
  maxBuysPerExchange: 2,
  repeatBuyRank: 3,
  // The market-open sprint runs this close to each open; its research pause takes this many names.
  sprintLeadMinutes: 15,
  preopenFocusNames: 8,
  qualityGate: "shadow",
  momentumGate: "shadow",
  trailingExit: "shadow",
  stagnationRotation: "shadow",
  riskParitySizing: "shadow",
  trailActivatePct: 12,
  trailAtrMult: 1.5,
  stagnationTradingDays: 20,
  stagnationMaxGainPct: 2.5,
  // Holding-for-candidate rotation (shadow only: logged and scored, never traded). A rotation
  // needs the candidate's 20-day edge to beat the weakest holding's by costs plus a margin.
  rotationCostPct: 0.8,
  rotationMarginPct: 2,
  rotationMinHoldDays: 5,
  rotationMaxPerWeek: 2,
  targetAtrPct: 2,
  earningsBlockDays: 5,
});

const invalidStrategyKeys = new Set();

function strategyMode(env, key, fallback) {
  const raw = env[key];
  if (raw == null || String(raw).trim() === "") return fallback;
  const mode = String(raw).trim().toLowerCase();
  if (STRATEGY_MODES.includes(mode)) return mode;
  if (!invalidStrategyKeys.has(key)) {
    invalidStrategyKeys.add(key);
    logger.business("[agent] strategySettingInvalid", {
      action: "strategySettingInvalid",
      reason: "strategy_mode_unknown",
      setting: key,
    });
  }
  return "off";
}

function strategyNumber(env, key, fallback) {
  const n = Number(env[key]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Pinned strategy knobs. Unknown mode strings become `off`.
 * Hydrated env is the only input; callers do not read these keys themselves.
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveStrategySettingsFromEnv(env = process.env) {
  return Object.freeze({
    minSharedRounds: strategyNumber(
      env,
      "AGENT_SLATE_MIN_SHARED_ROUNDS",
      STRATEGY_DEFAULTS.minSharedRounds
    ),
    stockSeats: strategyNumber(env, "AGENT_SLATE_STOCK_SEATS", STRATEGY_DEFAULTS.stockSeats),
    etfSeats: strategyNumber(env, "AGENT_SLATE_ETF_SEATS", STRATEGY_DEFAULTS.etfSeats),
    buyZone: strategyNumber(env, "AGENT_SLATE_BUY_ZONE", STRATEGY_DEFAULTS.buyZone),
    benchMarginRounds: strategyNumber(
      env,
      "AGENT_SLATE_BENCH_MARGIN_ROUNDS",
      STRATEGY_DEFAULTS.benchMarginRounds
    ),
    benchDays: strategyNumber(env, "AGENT_SLATE_BENCH_DAYS", STRATEGY_DEFAULTS.benchDays),
    maxBuysPerExchange: strategyNumber(
      env,
      "AGENT_MAX_BUYS_PER_EXCHANGE",
      STRATEGY_DEFAULTS.maxBuysPerExchange
    ),
    repeatBuyRank: strategyNumber(env, "AGENT_REPEAT_BUY_RANK", STRATEGY_DEFAULTS.repeatBuyRank),
    sprintLeadMinutes: strategyNumber(
      env,
      "AGENT_SPRINT_LEAD_MINUTES",
      STRATEGY_DEFAULTS.sprintLeadMinutes
    ),
    preopenFocusNames: strategyNumber(
      env,
      "AGENT_PREOPEN_FOCUS_NAMES",
      STRATEGY_DEFAULTS.preopenFocusNames
    ),
    qualityGate: strategyMode(env, "AGENT_STRATEGY_QUALITY_GATE", STRATEGY_DEFAULTS.qualityGate),
    momentumGate: strategyMode(env, "AGENT_STRATEGY_MOMENTUM_GATE", STRATEGY_DEFAULTS.momentumGate),
    trailingExit: strategyMode(env, "AGENT_STRATEGY_TRAILING_EXIT", STRATEGY_DEFAULTS.trailingExit),
    stagnationRotation: strategyMode(
      env,
      "AGENT_STRATEGY_STAGNATION_ROTATION",
      STRATEGY_DEFAULTS.stagnationRotation
    ),
    riskParitySizing: strategyMode(
      env,
      "AGENT_STRATEGY_RISK_PARITY_SIZING",
      STRATEGY_DEFAULTS.riskParitySizing
    ),
    trailActivatePct: strategyNumber(
      env,
      "AGENT_STRATEGY_TRAIL_ACTIVATE_PCT",
      STRATEGY_DEFAULTS.trailActivatePct
    ),
    trailAtrMult: strategyNumber(
      env,
      "AGENT_STRATEGY_TRAIL_ATR_MULT",
      STRATEGY_DEFAULTS.trailAtrMult
    ),
    stagnationTradingDays: strategyNumber(
      env,
      "AGENT_STRATEGY_STAGNATION_TRADING_DAYS",
      STRATEGY_DEFAULTS.stagnationTradingDays
    ),
    stagnationMaxGainPct: strategyNumber(
      env,
      "AGENT_STRATEGY_STAGNATION_MAX_GAIN_PCT",
      STRATEGY_DEFAULTS.stagnationMaxGainPct
    ),
    rotationCostPct: strategyNumber(
      env,
      "AGENT_ROTATION_COST_PCT",
      STRATEGY_DEFAULTS.rotationCostPct
    ),
    rotationMarginPct: strategyNumber(
      env,
      "AGENT_ROTATION_MARGIN_PCT",
      STRATEGY_DEFAULTS.rotationMarginPct
    ),
    rotationMinHoldDays: strategyNumber(
      env,
      "AGENT_ROTATION_MIN_HOLD_DAYS",
      STRATEGY_DEFAULTS.rotationMinHoldDays
    ),
    rotationMaxPerWeek: strategyNumber(
      env,
      "AGENT_ROTATION_MAX_PER_WEEK",
      STRATEGY_DEFAULTS.rotationMaxPerWeek
    ),
    targetAtrPct: strategyNumber(
      env,
      "AGENT_STRATEGY_TARGET_ATR_PCT",
      STRATEGY_DEFAULTS.targetAtrPct
    ),
    earningsBlockDays: strategyNumber(
      env,
      "AGENT_STRATEGY_EARNINGS_BLOCK_DAYS",
      STRATEGY_DEFAULTS.earningsBlockDays
    ),
  });
}

export const ENTRY_EVENT_CLASSIFICATIONS = Object.freeze([
  "earnings",
  "guidance",
  "m&a",
  "quarterly report",
  "annual report",
]);

export const ENTRY_DEFAULTS = Object.freeze({
  requireEntryDecision: true,
  filingEventDays: 5,
  filingUnreachableDays: 30,
  maxAdvPct: 5,
  maxSectorWeightPct: 15,
  maxSectorHoldings: 3,
  maxCountryWeightPct: 50,
});

export function checkResult(reasons = [], facts = {}) {
  return {
    ok: reasons.length === 0,
    reasons: [...reasons],
    facts,
  };
}

export function parsePositiveNumber(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Entry-decision fields from env. Master switch stays on unless set to "false".
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveEntryLimitsFromEnv(env = process.env) {
  const filingEventDays = Number(env.AGENT_FILING_EVENT_DAYS);
  const maxAdvPct = Number(env.AGENT_RISK_MAX_ADV_PCT);
  const maxSectorWeightPct = Number(env.AGENT_RISK_MAX_SECTOR_WEIGHT_PCT);
  const maxCountryWeightPct = Number(env.AGENT_RISK_MAX_COUNTRY_WEIGHT_PCT);
  return {
    requireEntryDecision: env.AGENT_RISK_REQUIRE_ENTRY_DECISION !== "false",
    filingEventDays: parsePositiveNumber(filingEventDays, ENTRY_DEFAULTS.filingEventDays),
    filingUnreachableDays: ENTRY_DEFAULTS.filingUnreachableDays,
    maxAdvPct: parsePositiveNumber(maxAdvPct, ENTRY_DEFAULTS.maxAdvPct),
    maxSectorWeightPct: parsePositiveNumber(maxSectorWeightPct, ENTRY_DEFAULTS.maxSectorWeightPct),
    maxSectorHoldings: ENTRY_DEFAULTS.maxSectorHoldings,
    maxCountryWeightPct: parsePositiveNumber(
      maxCountryWeightPct,
      ENTRY_DEFAULTS.maxCountryWeightPct
    ),
  };
}
