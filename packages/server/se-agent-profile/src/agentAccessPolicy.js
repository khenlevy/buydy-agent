/**
 * How the local agent may reach anything outside this Mac. One module, so the security rules
 * live in one place (local-agent-trader-control §0b):
 *
 * - Owner mode: every endpoint is loopback. Remote hosts are reached only through the
 *   one-way SSH tunnel, whose forwards bind 127.0.0.1 on both ends.
 * - Customer mode: STOCKS_API_URL is https to a hostname. Ollama, IBKR, and Mongo stay
 *   on loopback. A droplet host is refused. The mode is AGENT_DEPLOY_MODE, never inferred.
 * - The tunnel runs non-interactive, pins the host key, and never forwards the agent, X11,
 *   a TTY or a remote port.
 * - The agent prefers a scoped identity (AGENT_SSH_USER / AGENT_SSH_IDENTITY_FILE, and
 *   AGENT_MONGO_USERNAME / AGENT_MONGO_PASSWORD) over the admin ones. Without them it keeps the
 *   shared ones and says so (`scoped: false`).
 */
import { AgentProfileError } from "./resolveAgentProfile.js";

/** The only two remote services, each forwarded 127.0.0.1:<port> → droplet 127.0.0.1:<port>. */
export const AGENT_TUNNEL_FORWARDS = Object.freeze({
  mongo: Object.freeze({ localPort: 27017, remotePort: 27017 }),
  api: Object.freeze({ localPort: 3001, remotePort: 3001 }),
});

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(
    String(host || "")
      .trim()
      .toLowerCase()
  );
}

export const AGENT_DEPLOY_MODES = Object.freeze(["owner", "customer"]);

function isIpHost(host) {
  const value = String(host || "")
    .trim()
    .toLowerCase();
  if (!value) return false;
  if (value.includes(":")) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value);
}

/**
 * `owner` is the SSH tunnel on this Mac. `customer` is an HTTPS API and local Mongo.
 * Unset is refused. A droplet host in customer mode is refused even if the shell exported it.
 * @param {Record<string, string|undefined>} env
 */
export function resolveAgentDeployMode(env) {
  const mode = String(env?.AGENT_DEPLOY_MODE || "")
    .trim()
    .toLowerCase();
  if (mode !== "owner" && mode !== "customer") {
    throw new AgentProfileError(
      "agent_deploy_mode_missing",
      "AGENT_DEPLOY_MODE must be owner or customer.",
      { mode: mode || null }
    );
  }
  const droplet = String(env.DO_DROPLET_HOST || env.SSH_HOST || "").trim();
  if (mode === "customer" && droplet) {
    throw new AgentProfileError(
      "customer_droplet_host_refused",
      "Customer mode refuses DO_DROPLET_HOST. This checkout does not open an SSH tunnel.",
      { host: droplet }
    );
  }
  return mode;
}

function assertCustomerStocksApi(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new AgentProfileError(
      "customer_api_refused",
      "Set STOCKS_API_URL to an https:// address, or http://127.0.0.1 for a local API.",
      { stocksApi: value || null }
    );
  }
  const host = url.hostname;
  if (url.protocol === "https:" && host && !isLoopbackHost(host) && !isIpHost(host)) return;
  if (url.protocol === "http:" && isLoopbackHost(host)) return;
  throw new AgentProfileError(
    "customer_api_refused",
    "STOCKS_API_URL must be https:// to a hostname. http:// is only allowed on loopback.",
    { stocksApi: value, protocol: url.protocol, host }
  );
}

function hostOf(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  try {
    return new URL(text.includes("://") ? text : `tcp://${text}`).hostname;
  } catch {
    return text.split(/[:/]/)[0];
  }
}

/**
 * Endpoints the running agent talks to. Each must be loopback.
 * @param {Record<string, string|undefined>} env
 */
export function agentEndpoints(env) {
  return {
    stocksApi: env.STOCKS_API_URL || "http://127.0.0.1:3001",
    mongo: env.MONGO_HOST || "127.0.0.1",
    ollama: env.OLLAMA_BASE_URL || env.AGENT_LLM_BASE_URL || "http://127.0.0.1:11434",
    ibkrGateway: env.IBKR_GATEWAY_URL || "https://127.0.0.1:5055",
  };
}

/** Throws AgentProfileError `endpoint_not_loopback` naming every remote endpoint. */
export function assertLoopbackEndpoints(env) {
  const mode = resolveAgentDeployMode(env);
  const endpoints = agentEndpoints(env);
  if (mode === "customer") {
    if (!String(env.STOCKS_API_URL || "").trim()) {
      throw new AgentProfileError(
        "customer_api_refused",
        "Set STOCKS_API_URL to an https:// address, or http://127.0.0.1 for a local API."
      );
    }
    assertCustomerStocksApi(endpoints.stocksApi);
  }
  const remote = Object.entries(endpoints)
    .filter(([name]) => !(mode === "customer" && (name === "stocksApi" || name === "mongo")))
    .map(([name, value]) => ({ name, host: hostOf(value) }))
    .filter((e) => !isLoopbackHost(e.host));
  const mongoUrl = String(env.MONGO_URL || "").trim();
  if (mode !== "customer" && mongoUrl) {
    const host = hostOf(mongoUrl);
    if (host && !isLoopbackHost(host)) remote.push({ name: "mongo", host });
  }
  if (remote.length) {
    throw new AgentProfileError(
      "endpoint_not_loopback",
      `Agent endpoints must be loopback (reach the droplet only through the SSH tunnel): ${remote
        .map((e) => `${e.name}=${e.host}`)
        .join(", ")}`,
      { remote }
    );
  }
  return true;
}

/**
 * `ssh` arguments for the one-way tunnel. `forwards` is a list of { localPort, remotePort }.
 * @param {{ sshHost: string, forwards: Array<{localPort:number, remotePort:number}>, user?: string, identityFile?: string }} opts
 */
export function buildAgentSshArgs({ sshHost, forwards, user = "", identityFile = "" }) {
  const options = [
    "BatchMode=yes",
    "StrictHostKeyChecking=yes",
    "IdentitiesOnly=yes",
    "ForwardAgent=no",
    "ForwardX11=no",
    "PermitLocalCommand=no",
    "RequestTTY=no",
    "GatewayPorts=no",
    "Tunnel=no",
    "ExitOnForwardFailure=yes",
    "ServerAliveInterval=60",
    "ServerAliveCountMax=3",
  ];
  return [
    "-f",
    "-N",
    ...options.flatMap((o) => ["-o", o]),
    ...(identityFile ? ["-i", identityFile] : []),
    ...(user ? ["-l", user] : []),
    ...forwards.flatMap((f) => ["-L", `127.0.0.1:${f.localPort}:127.0.0.1:${f.remotePort}`]),
    sshHost,
  ];
}

/** The SSH identity the tunnel uses: the scoped one when configured. */
export function selectAgentSshIdentity(fileEnv) {
  const user = String(fileEnv.AGENT_SSH_USER || "").trim();
  const identityFile = String(fileEnv.AGENT_SSH_IDENTITY_FILE || "").trim();
  return { user, identityFile, scoped: Boolean(user && identityFile) };
}

/** The Mongo credential the agent uses: AGENT_MONGO_* when both are set, else MONGO_*. */
export function selectAgentMongoCredentials(fileEnv) {
  const username = String(fileEnv.AGENT_MONGO_USERNAME || "").trim();
  const password = String(fileEnv.AGENT_MONGO_PASSWORD || "");
  if (username && password) return { username, password, scoped: true };
  return {
    username: String(fileEnv.MONGO_USERNAME || ""),
    password: String(fileEnv.MONGO_PASSWORD || ""),
    scoped: false,
  };
}

/** Collections the agent owns (readWrite for the scoped Mongo user). */
export const AGENT_OWNED_COLLECTIONS = Object.freeze([
  "agent_trader_journal",
  "agent_trader_memory",
  "agent_opportunity_index",
  "agent_order_intents",
  "agent_paper_trades",
  "agent_sale_cooldowns",
  "agent_research_cases",
  "agent_research_cursor",
  "agent_research_decisions",
  "agent_research_evidence",
]);

/**
 * Market collections the agent still reads directly (read-only) until those reads move behind
 * the stocks-api agent gateway: the shock watchlist (metrics, technicals, fundamentals),
 * dossierContext (tracked_indexes), and filings (disclosure collections).
 */
export const AGENT_READ_ONLY_COLLECTIONS = Object.freeze([
  "metrics",
  "technicals",
  "tracked_indexes",
  "market_disclosures",
  "disclosure_fundamentals",
  "disclosure_revisions",
  "disclosure_extraction_traces",
]);
