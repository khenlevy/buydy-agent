// Starts and stops the trader launchd timers (start also loads Ollama; stop also frees it from RAM).

import {
  ALL_TRADER_LAUNCHD_LABELS,
  conflictingTraderLabels,
  resolveLaunchProfile,
  traderLaunchdLabel,
} from "../../security/agentLaunchProfile.js";
import { CLIENT_LOGIN_LABEL } from "../../install/loginItem.js";
import {
  isLaunchAgentLoaded,
  loadLaunchAgent,
  removeLaunchAgent,
  unloadLaunchAgent,
} from "./launchctl.js";
import { agentHomeDir, launchAgentPlistPath } from "./localMacPaths.js";
import { ensureOllamaLaunchAgent, stopOllamaDaemon } from "./ollamaDaemon.js";
import { traderLaunchAgentPlistPath, writeTraderLaunchAgentPlist } from "./traderLaunchAgent.js";

const labelOf = (env) => traderLaunchdLabel(env, agentHomeDir);
const profileOf = (env) => resolveLaunchProfile(env, agentHomeDir).profile;

/**
 * Start the trader scheduler timers only (`launchd` load). Rewrites the plist
 * from the current hydrated env (dev vs prod) then loads it. Does not release code.
 */
export function startTraderSchedulerTimers(env = process.env) {
  const label = labelOf(env);
  // The live trader is the client install; it holds the IBKR session as paper would.
  const conflicts = conflictingTraderLabels(label);
  const blocking = (conflicts.length ? [...conflicts, CLIENT_LOGIN_LABEL] : []).filter((other) =>
    isLaunchAgentLoaded(other)
  );
  if (blocking.length) {
    // paper and live share one IBKR gateway session: never both at once.
    return {
      ok: false,
      action: "start-timers",
      reason: "ibkr_gateway_in_use_by_other_profile",
      label,
      blocking,
      timersRunning: false,
    };
  }
  // A conflicting profile that is stopped but still has its plist would start beside this one at login.
  for (const other of conflicts) removeLaunchAgent(launchAgentPlistPath(other));
  const ollama = ensureOllamaLaunchAgent();
  const plistPath = writeTraderLaunchAgentPlist(env);
  unloadLaunchAgent(plistPath);
  const loaded = loadLaunchAgent(plistPath);
  return {
    ok: loaded,
    action: "start-timers",
    label,
    plistPath,
    profile: profileOf(env)?.name || "legacy",
    nodeEnv: env.NODE_ENV || "production",
    brokerMode: profileOf(env)?.brokerMode || null,
    timersRunning: isLaunchAgentLoaded(label),
    ollamaRunning: ollama.ollamaRunning === true,
    ollamaStarted: ollama.started === true,
  };
}

/**
 * Stop this env's profile's trader timers and drop its login item (start writes it again). Ollama is shared by every profile, so it stops (and
 * the model leaves RAM) only when no other trader is still loaded.
 * Research cases, the screen, and the seated board stay stored.
 */
export function stopTraderSchedulerTimers(env = process.env) {
  const label = labelOf(env);
  const plistPath = traderLaunchAgentPlistPath(env);
  removeLaunchAgent(plistPath);
  const othersRunning = [...ALL_TRADER_LAUNCHD_LABELS, CLIENT_LOGIN_LABEL].filter(
    (other) => other !== label && isLaunchAgentLoaded(other)
  );
  const ollama = othersRunning.length ? { ollamaRunning: true } : stopOllamaDaemon();
  return {
    ok: true,
    action: "stop-timers",
    label,
    plistPath,
    timersRunning: isLaunchAgentLoaded(label),
    othersRunning,
    ollamaRunning: ollama.ollamaRunning,
  };
}
