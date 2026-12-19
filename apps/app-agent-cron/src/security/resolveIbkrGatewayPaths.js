import path from "node:path";
import { agentHome } from "@buydy/se-agent-profile";

/**
 * @param {NodeJS.ProcessEnv} [env]
 */
export function resolveIbkrGatewayPaths(env = process.env) {
  const root = agentHome(env);
  const installDir = env.IBKR_GATEWAY_INSTALL_DIR || path.join(root, ".ibkr-gateway");
  // The gateway is one process shared by the IBKR profiles: its logs stay in the shared root,
  // not in a profile's storage dir.
  const logDir = path.join(root, "logs", "agent-trader");
  return { root, installDir, logDir };
}
