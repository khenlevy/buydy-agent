// Filesystem locations for the local Mac release: the package, the agent home, LaunchAgents plists, and the agent log dir.

import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agentHome } from "@buydy/se-agent-profile";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const packageRoot = path.resolve(__dirname, "../../..");
/** The agent home (repo root from source, BUYDY_AGENT_HOME when installed); see se-agent-profile agentHome. */
export const agentHomeDir = agentHome();

/** `~/Library/LaunchAgents` (resolved at call time). */
export function launchAgentsDir() {
  return path.join(os.homedir(), "Library", "LaunchAgents");
}

/** `~/Library/LaunchAgents/<label>.plist` */
export function launchAgentPlistPath(label) {
  return path.join(launchAgentsDir(), `${label}.plist`);
}

/** Logs of processes every profile shares (Ollama): `<agent home>/logs/agent-trader`. */
export function sharedProcessLogDir() {
  return path.join(agentHomeDir, "logs", "agent-trader");
}

/** The trader's storage dir: `AGENT_AUDIT_LOG_DIR` (set from the profile), else the legacy root. */
export function agentLogDir(env) {
  return env.AGENT_AUDIT_LOG_DIR || path.join(agentHomeDir, "logs", "agent-trader");
}
