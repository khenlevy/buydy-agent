import {
  agentEnvFilePath,
  agentHome,
  agentTradingSettings,
  customerSizing,
  loadCustomerEnv,
  parseSimpleDotEnvFile,
} from "@buydy/se-agent-profile";
import { localMacAgentEnvForwardKeys } from "../deployConfig.js";
import { applyProfileOwnerScope, resolveLaunchProfile } from "./security/agentLaunchProfile.js";

/** Load `.env`, then fill the customer runtime. Launcher values win. */
export function bootCustomerProcess(env = process.env) {
  loadCustomerEnv(env);
  return hydrateCustomerEnv(env);
}

/** The customer `.env` must agree with the named profile before the trader starts. */
export function assertCustomerBrokerProfile(env = process.env) {
  const launch = resolveLaunchProfile(env, agentHome(env));
  const winningFile = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
  if (launch.profile) {
    launch.assertCoherent(env);
    if (launch.profile.accountKind !== "none") {
      launch.assertCoherent({ ...winningFile, AGENT_PROFILE: launch.profile.name });
    }
  }
  return env;
}

/** Pick up a token the local settings page saved after the trader started. */
export function reloadCustomerAgentToken(env = process.env) {
  const fileEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
  const token = String(fileEnv.STOCKS_AGENT_ACCESS_TOKEN || "").trim();
  if (token) env.STOCKS_AGENT_ACCESS_TOKEN = token;
  return env;
}

/** Fill customer runtime keys from the agent-home `.env`. Launcher values win. */
export function hydrateCustomerEnv(env = process.env) {
  const fileEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
  const pinnedKeys = new Set([
    ...localMacAgentEnvForwardKeys,
    "AGENT_BROKER_MODE",
    "AGENT_ALLOW_ORDER_PLACEMENT",
    "AGENT_SCHEDULE_INTERVAL_MINUTES",
    "STOCKS_API_URL",
    "MONGO_URL",
    "MONGO_HOST",
  ]);
  pinnedKeys.delete("AGENT_PROFILE");
  pinnedKeys.delete("AGENT_DEPLOY_MODE");
  for (const key of pinnedKeys) {
    if (!env[key] && fileEnv[key]) env[key] = fileEnv[key];
  }
  const launch = resolveLaunchProfile(env, agentHome(env));
  const settings = agentTradingSettings(launch.profile);
  for (const [key, value] of Object.entries(settings)) {
    env[key] = value;
  }
  // The user's own size: small by default, raised in `.env`, never past the profile's ceiling.
  Object.assign(env, customerSizing(fileEnv, settings));
  if (launch.profile) Object.assign(env, launch.runtimeEnv);
  applyProfileOwnerScope(launch);
  return env;
}
