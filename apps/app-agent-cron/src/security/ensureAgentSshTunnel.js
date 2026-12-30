import { localMacAgentEnvForwardKeys } from "../../deployConfig.js";
import { applyProfileOwnerScope, resolveLaunchProfile } from "./agentLaunchProfile.js";
import { assertCustomerBrokerProfile, hydrateCustomerEnv } from "../customerEnv.js";
import {
  agentEnvFilePath,
  agentHome,
  agentTradingSettings,
  parseSimpleDotEnvFile,
} from "@buydy/se-agent-profile";

export { parseSimpleDotEnvFile } from "@buydy/se-agent-profile";

/**
 * Fills agent + IBKR settings from one repo-root env file.
 *
 * With an agent profile (`AGENT_PROFILE` = sim | paper | live, see @buydy/se-agent-profile) the
 * profile names the file: dev profiles read `.env.dev` only and never inherit an agent key from
 * `.env.production`; live reads `.env.production` only. The profile's derived values (storage
 * dir, owner scope, broker mode, trace port) are then written over env.
 *
 * Without a profile (the live agent before its storage split): the pre-profile behaviour,
 * logged once as `agentProfileLegacyMode`.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
function isCustomerDeploy(env) {
  return (
    String(env.AGENT_DEPLOY_MODE || "")
      .trim()
      .toLowerCase() === "customer"
  );
}

export function hydrateAgentConfigEnv(env = process.env) {
  if (isCustomerDeploy(env)) return hydrateCustomerEnv(env);
  const prodEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.production"));
  const devEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.dev"));
  const launch = resolveLaunchProfile(env, agentHome());
  let merged;
  let winningFile;
  if (launch.profile) {
    winningFile = launch.profile.envFile === ".env.production" ? prodEnv : devEnv;
    merged = winningFile;
  } else {
    const profile = String(env.AGENT_ENV_PROFILE || env.NODE_ENV || "development")
      .trim()
      .toLowerCase();
    const useDevOverlay = profile === "development" || profile === "dev";
    merged = useDevOverlay ? { ...prodEnv, ...devEnv } : prodEnv;
    winningFile = useDevOverlay ? devEnv : prodEnv;
  }
  const pinnedKeys = new Set([
    ...localMacAgentEnvForwardKeys,
    "AGENT_BROKER_MODE",
    "AGENT_ALLOW_ORDER_PLACEMENT",
    "AGENT_SCHEDULE_INTERVAL_MINUTES",
  ]);
  // The profile comes from the launcher only, never from an env file.
  pinnedKeys.delete("AGENT_PROFILE");

  for (const key of pinnedKeys) {
    if (winningFile[key]) {
      env[key] = winningFile[key];
    } else if (!env[key] && merged[key]) {
      env[key] = merged[key];
    }
  }

  // Same trading config in dev and prod. The profile file does not change it.
  for (const [key, value] of Object.entries(agentTradingSettings(launch.profile))) {
    env[key] = value;
  }

  if (launch.profile) Object.assign(env, launch.runtimeEnv);
  applyProfileOwnerScope(launch);
  return env;
}

const BROKER_PROFILE_KEYS = Object.freeze(["AGENT_BROKER_MODE", "AGENT_ALLOW_ORDER_PLACEMENT"]);

/**
 * The profile file is the only source for broker mode and order placement, and with an agent
 * profile the whole env must agree with it (account kind, trading mode, broker mode). A start
 * that disagrees exits before it can turn orders off, stop the IBKR keepalive, or rewrite the
 * book as fake sales.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function assertBrokerProfilePinned(env = process.env) {
  const launch = resolveLaunchProfile(env, agentHome());
  if (isCustomerDeploy(env)) return assertCustomerBrokerProfile(env);
  const useDevOverlay = launch.profile
    ? launch.profile.envFile === ".env.dev"
    : ["development", "dev"].includes(
        String(env.AGENT_ENV_PROFILE || env.NODE_ENV || "development")
          .trim()
          .toLowerCase()
      );
  const winningFile = parseSimpleDotEnvFile(
    agentEnvFilePath(useDevOverlay ? ".env.dev" : ".env.production")
  );
  if (launch.profile) {
    launch.assertCoherent(env);
    // An IBKR profile's file must itself agree (an ibkr-live file under the paper profile
    // refuses instead of being silently rewritten). sim uses no broker keys from the file.
    if (launch.profile.accountKind !== "none") {
      launch.assertCoherent({ ...winningFile, AGENT_PROFILE: launch.profile.name });
    }
  }
  const keysToMatch = launch.profile ? ["AGENT_ALLOW_ORDER_PLACEMENT"] : BROKER_PROFILE_KEYS;
  const drifted = keysToMatch.filter(
    (key) => winningFile[key] && String(env[key] ?? "") !== String(winningFile[key])
  );
  if (drifted.length) {
    const err = new Error(
      `Refusing to start: ${drifted.join(", ")} does not match the ${useDevOverlay ? "dev" : "production"} env file.`
    );
    err.code = "BROKER_PROFILE_DRIFT";
    throw err;
  }
  return env;
}
