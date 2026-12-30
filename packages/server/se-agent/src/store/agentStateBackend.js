/**
 * The process-wide agent state door. Owner boot installs the Mongo backend. A client start
 * installs the HTTP backend. Tests pass `getDb` and skip this.
 */
let backend = null;
let reconnectDataPath = async () => null;

/** @param {object|null} next */
export function installAgentStateBackend(next) {
  backend = next && typeof next === "object" ? next : null;
  return backend;
}

export function agentStateBackend() {
  return backend;
}

/** HTTP backend when a client start installed one; otherwise null. */
export function httpAgentState() {
  return backend?.kind === "http" ? backend : null;
}

/** @param {Function|null} fn */
export function installReconnectDataPath(fn) {
  reconnectDataPath = typeof fn === "function" ? fn : async () => null;
  return reconnectDataPath;
}

export function reconnectAgentDataPath() {
  return reconnectDataPath();
}
