/**
 * Which agent profile this process runs, from the launcher's `AGENT_PROFILE`, and the guards a
 * start must pass. The profile table itself lives in @buydy/se-agent-profile; this module only
 * decides when it applies on this Mac:
 *
 * - sim / paper: always (own launchd label, storage dir, Mongo owner scope, `.env.dev` only).
 *   A dev run that names no profile (NODE_ENV / AGENT_ENV_PROFILE dev) is `paper`; any other
 *   run that names none is `live`. Nothing falls into another profile's storage by omission.
 * - live: once `logs/agent-trader/live` exists (created by `yarn agent:profile:split`). Before
 *   that the live agent keeps the pre-profile layout, so a restart from this checkout cannot
 *   strand its book. Logged as `agentProfileLegacyMode`.
 */
import fs from "node:fs";
import logger from "@buydy/se-logger";
import { setLocalOwnerUserId } from "@buydy/se-agent";
import {
  AGENT_PROFILES,
  agentProfileRuntimeEnv,
  legacyAgentStorageDir,
  agentStorageDir,
  assertAgentProfile,
  assertAgentStorageReady,
  resolveAgentProfile,
} from "@buydy/se-agent-profile";

let legacyLogged = false;

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string} repoRoot
 * @param {typeof fs} [fsImpl]
 * @returns {{ profile: object|null, runtimeEnv: Record<string,string>, legacy: boolean, assertCoherent: (env: object) => object }}
 */
export function resolveLaunchProfile(env, repoRoot, fsImpl = fs) {
  const declared = String(env?.AGENT_PROFILE ?? "").trim();
  const devStage = ["dev", "development"].includes(
    String(env?.AGENT_ENV_PROFILE || env?.NODE_ENV || "")
      .trim()
      .toLowerCase()
  );
  // No profile named: dev runs as paper; a production run is live (legacy until split).
  const profile = resolveAgentProfile(
    declared ? env : { AGENT_PROFILE: devStage ? "paper" : "live" }
  );
  if (profile.name === "live" && !fsImpl.existsSync(agentStorageDir(profile, repoRoot))) {
    return legacy("live_storage_not_split");
  }
  return {
    profile,
    legacy: false,
    runtimeEnv: agentProfileRuntimeEnv(profile, repoRoot),
    assertCoherent: (e) => assertAgentProfile(e),
  };
}

function legacy(reason) {
  if (!legacyLogged) {
    legacyLogged = true;
    logger.business("agent profile: legacy layout (shared logs/agent-trader)", {
      action: "agentProfileLegacyMode",
      reason,
    });
  }
  return { profile: null, legacy: true, runtimeEnv: {}, assertCoherent: (e) => e };
}

/**
 * Scopes this process's Mongo owner id to the profile (no-op in legacy mode, which is live).
 * Called by hydrateAgentConfigEnv, the one env entry every agent process runs.
 */
export function applyProfileOwnerScope(launch) {
  if (launch?.profile) setLocalOwnerUserId(launch.profile.ownerUserId);
}

/**
 * In the legacy layout no profile writes the state dirs, and the IBKR safety state, the
 * contract-to-symbol map and the self-heal log then fall back to the folder the code runs from.
 * From the repo that is the same legacy dir; on a client install it is `releases/<sha>`, which a
 * new release replaces, so the map started empty after every update and held names were no
 * longer matched to their theses. Pin both dirs to the legacy storage dir unless already set.
 */
export function pinLegacyStateDirs(env, repoRoot) {
  const dir = legacyAgentStorageDir(repoRoot);
  if (!String(env.AGENT_AUDIT_LOG_DIR || "").trim()) env.AGENT_AUDIT_LOG_DIR = dir;
  if (!String(env.IBKR_SELF_HEAL_LOG_DIR || "").trim()) env.IBKR_SELF_HEAL_LOG_DIR = dir;
  return dir;
}

/**
 * Process boot for the trader: verify the profile against env and storage, then scope the Mongo
 * owner id. Throws AgentProfileError (action `agentProfileRefused`, a `reason`) on any conflict.
 * @returns {object|null} the profile, or null in legacy mode
 */
export function bootAgentProfile(env, repoRoot, fsImpl = fs) {
  const launch = resolveLaunchProfile(env, repoRoot, fsImpl);
  if (!launch.profile) {
    pinLegacyStateDirs(env, repoRoot);
    return null;
  }
  const profile = launch.assertCoherent(env);
  assertAgentStorageReady(profile, repoRoot, env.IBKR_ACCOUNT_ID, fsImpl);
  fsImpl.mkdirSync(agentStorageDir(profile, repoRoot), { recursive: true });
  setLocalOwnerUserId(profile.ownerUserId);
  logger.business(`agent profile: ${profile.name}`, {
    action: "agentProfileBooted",
    profile: profile.name,
    realMoney: profile.realMoney,
    storageDir: agentStorageDir(profile, repoRoot),
  });
  return profile;
}

/** The launchd label this env's trader runs under: the profile's own, else the legacy one (= live). */
export function traderLaunchdLabel(env, repoRoot) {
  return (
    resolveLaunchProfile(env, repoRoot).profile?.launchdLabel || AGENT_PROFILES.live.launchdLabel
  );
}

/** Every trader label on this Mac, for "is any other trader still running" checks. */
export const ALL_TRADER_LAUNCHD_LABELS = Object.freeze(
  Object.values(AGENT_PROFILES).map((p) => p.launchdLabel)
);

/**
 * Labels that must not be loaded while `label` starts. IBKR profiles (paper, live) share one
 * Client Portal gateway and its single logged-in session, so they never run at the same time.
 * sim touches no broker and may run beside either.
 */
export function conflictingTraderLabels(label) {
  const self = Object.values(AGENT_PROFILES).find((p) => p.launchdLabel === label);
  if (!self || self.accountKind === "none") return [];
  return Object.values(AGENT_PROFILES)
    .filter((p) => p.name !== self.name && p.accountKind !== "none")
    .map((p) => p.launchdLabel);
}
