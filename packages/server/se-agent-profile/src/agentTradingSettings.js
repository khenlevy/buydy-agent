/**
 * Trading settings and risk brakes, per profile. Applied over whatever the env files or the
 * shell say (hydrateAgentConfigEnv), so an env edit can never loosen a brake.
 *
 * Today every profile carries the same values (moved unchanged from deployConfig
 * localMacTraderSettings on 2026-12-10). The caps are absolute USD; NAV-relative caps are a
 * separate decision for the owner (see local-agent-trader-control §2a), not made here.
 */
import { AGENT_PROFILES } from "./agentProfiles.js";

const SHARED = Object.freeze({
  AGENT_DATA_MODE: "api",
  AGENT_PLAYBOOK_ID: "continuous-paper-loop",
  AGENT_OPEN_BATCH_PERCENT: "25",
  AGENT_MAX_ITERATIONS: "20",
  AGENT_RISK_RESERVED_CASH_PCT: "13.75",
  AGENT_RISK_MAX_DEPLOYED_PCT: "86.25",
  AGENT_RISK_FIRST_ADD_PCT: "5",
  AGENT_RISK_MAX_OPEN_POSITIONS: "40",
  AGENT_RISK_MAX_POSITION_WEIGHT_PCT: "10",
  AGENT_RISK_MAX_NOTIONAL_USD: "150000",
  AGENT_RISK_MAX_DAILY_LOSS_USD: "2000",
  AGENT_RISK_MAX_DRAWDOWN_PCT: "8",
  AGENT_RISK_REQUIRE_STOP_LOSS: "true",
  AGENT_RISK_REQUIRE_THESIS: "true",
  AGENT_SLATE_MIN_SHARED_ROUNDS: "12",
  AGENT_SLATE_STOCK_SEATS: "24",
  AGENT_SLATE_ETF_SEATS: "12",
  AGENT_SLATE_BUY_ZONE: "8",
  AGENT_SLATE_BENCH_MARGIN_ROUNDS: "2",
  AGENT_SLATE_BENCH_DAYS: "5",
  AGENT_MAX_BUYS_PER_EXCHANGE: "2",
  AGENT_REPEAT_BUY_RANK: "3",
  AGENT_SPRINT_LEAD_MINUTES: "15",
  AGENT_PREOPEN_FOCUS_NAMES: "8",
  AGENT_STRATEGY_QUALITY_GATE: "shadow",
  AGENT_STRATEGY_MOMENTUM_GATE: "shadow",
  AGENT_STRATEGY_TRAILING_EXIT: "shadow",
  AGENT_STRATEGY_STAGNATION_ROTATION: "shadow",
  AGENT_STRATEGY_RISK_PARITY_SIZING: "shadow",
  AGENT_STRATEGY_TRAIL_ACTIVATE_PCT: "12",
  AGENT_STRATEGY_TRAIL_ATR_MULT: "1.5",
  AGENT_STRATEGY_STAGNATION_TRADING_DAYS: "20",
  AGENT_STRATEGY_STAGNATION_MAX_GAIN_PCT: "2.5",
  AGENT_ROTATION_COST_PCT: "0.8",
  AGENT_ROTATION_MARGIN_PCT: "2",
  AGENT_ROTATION_MIN_HOLD_DAYS: "5",
  AGENT_ROTATION_MAX_PER_WEEK: "2",
  AGENT_STRATEGY_TARGET_ATR_PCT: "2",
  AGENT_STRATEGY_EARNINGS_BLOCK_DAYS: "5",
});

export const AGENT_TRADING_SETTINGS = Object.freeze({
  sim: SHARED,
  paper: SHARED,
  live: SHARED,
});

/**
 * The settings for a profile; `null` (the pre-profile legacy layout, which is live) gets live's.
 * @param {{ name: string } | null} profile
 */
export function agentTradingSettings(profile) {
  const name = profile?.name || AGENT_PROFILES.live.name;
  return AGENT_TRADING_SETTINGS[name];
}

/**
 * A public install trades the user's own money, so it starts small. These keys are the size the
 * user chooses in their `.env`; unset keys take the starting value. The profile's own value stays
 * the ceiling, so a `.env` can raise the size up to it and never past it.
 */
export const CUSTOMER_START_SIZING = Object.freeze({
  AGENT_RISK_MAX_NOTIONAL_USD: "1000",
  AGENT_RISK_MAX_DAILY_LOSS_USD: "100",
  AGENT_RISK_MAX_OPEN_POSITIONS: "5",
});

/**
 * @param {Record<string, string|undefined>} fileEnv the user's `.env`
 * @param {Record<string, string>} profileSettings `agentTradingSettings(profile)`
 * @returns {Record<string, string>}
 */
export function customerSizing(fileEnv, profileSettings) {
  const out = {};
  for (const [key, start] of Object.entries(CUSTOMER_START_SIZING)) {
    const ceiling = Number(profileSettings[key]);
    const asked = Number(String(fileEnv?.[key] ?? "").trim());
    const chosen = Number.isFinite(asked) && asked > 0 ? asked : Number(start);
    out[key] = String(Number.isFinite(ceiling) && ceiling > 0 ? Math.min(chosen, ceiling) : chosen);
  }
  return out;
}
