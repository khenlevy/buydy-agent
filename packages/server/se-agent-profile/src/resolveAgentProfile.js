import { isIbkrPaperAccountId } from "@buydy/se-ibkr";
import { AGENT_PROFILES, AGENT_PROFILE_ENV_KEY, AGENT_PROFILE_NAMES } from "./agentProfiles.js";

/** A refused start: `reason` is a snake_case code, `action` is always `agentProfileRefused`. */
export class AgentProfileError extends Error {
  constructor(reason, message, details = {}) {
    super(message);
    this.name = "AgentProfileError";
    this.code = "AGENT_PROFILE_REFUSED";
    this.action = "agentProfileRefused";
    this.reason = reason;
    this.details = details;
  }
}

const text = (v) =>
  String(v ?? "")
    .trim()
    .toLowerCase();

/**
 * The profile row named by `AGENT_PROFILE`. No default: an unset or unknown name refuses,
 * so a start can never fall into another profile's account or storage by omission.
 * @param {Record<string, string|undefined>} env
 */
export function resolveAgentProfile(env) {
  const name = text(env?.[AGENT_PROFILE_ENV_KEY]);
  if (!name) {
    throw new AgentProfileError(
      "agent_profile_unset",
      `${AGENT_PROFILE_ENV_KEY} is not set. Use one of: ${AGENT_PROFILE_NAMES.join(", ")}.`
    );
  }
  const profile = AGENT_PROFILES[name];
  if (!profile) {
    throw new AgentProfileError(
      "agent_profile_unknown",
      `${AGENT_PROFILE_ENV_KEY}="${name}" is not a profile. Use one of: ${AGENT_PROFILE_NAMES.join(", ")}.`,
      { name }
    );
  }
  return profile;
}

/**
 * Every way `env` disagrees with `profile`, as `{ reason, message }`. Empty means coherent.
 * Checked: broker mode, IBKR trading mode, account kind (live never runs a DU/DF account, paper
 * never runs anything else), and the legacy dev/production switch.
 * @param {typeof AGENT_PROFILES[keyof typeof AGENT_PROFILES]} profile
 * @param {Record<string, string|undefined>} env
 */
export function agentProfileConflicts(profile, env) {
  const conflicts = [];
  const add = (reason, message) => conflicts.push({ reason, message });

  const brokerMode = text(env.AGENT_BROKER_MODE);
  if (brokerMode && brokerMode !== profile.brokerMode) {
    add(
      "broker_mode_mismatch",
      `AGENT_BROKER_MODE="${brokerMode}" but profile ${profile.name} uses "${profile.brokerMode}".`
    );
  }

  const legacy = text(env.AGENT_ENV_PROFILE);
  const legacyStage = legacy === "dev" || legacy === "development" ? "dev" : legacy ? "prod" : "";
  if (legacyStage && legacyStage !== profile.stage) {
    add(
      "env_profile_mismatch",
      `AGENT_ENV_PROFILE="${legacy}" is ${legacyStage}, profile ${profile.name} is ${profile.stage}.`
    );
  }

  if (profile.accountKind === "none") return conflicts;

  const tradingMode = text(env.IBKR_TRADING_MODE);
  if (tradingMode && tradingMode !== profile.ibkrTradingMode) {
    add(
      "ibkr_trading_mode_mismatch",
      `IBKR_TRADING_MODE="${tradingMode}" but profile ${profile.name} uses "${profile.ibkrTradingMode}".`
    );
  }
  const account = String(env.IBKR_ACCOUNT_ID || "").trim();
  if (!account) {
    add("ibkr_account_missing", `Profile ${profile.name} needs IBKR_ACCOUNT_ID.`);
  } else if (profile.accountKind === "live" && isIbkrPaperAccountId(account)) {
    add("live_profile_paper_account", `Profile live refuses a paper account (DU/DF prefix).`);
  } else if (profile.accountKind === "paper" && !isIbkrPaperAccountId(account)) {
    add(
      "paper_profile_live_account",
      `Profile paper refuses a non-paper account (no DU/DF prefix).`
    );
  }
  return conflicts;
}

/**
 * The profile, or an AgentProfileError naming the first conflict (all conflicts in `details`).
 * @param {Record<string, string|undefined>} env
 */
export function assertAgentProfile(env) {
  const profile = resolveAgentProfile(env);
  const conflicts = agentProfileConflicts(profile, env);
  if (conflicts.length) {
    throw new AgentProfileError(conflicts[0].reason, conflicts[0].message, {
      profile: profile.name,
      conflicts,
    });
  }
  return profile;
}
