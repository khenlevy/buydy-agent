import path from "node:path";
import logger from "@buydy/se-logger";
import {
  createApiDataProvider,
  repairIbkrHeldSymbols,
  resolveAgentLlmClient,
  resolveBrokerAdapter,
  agentTraderLogDir,
} from "@buydy/se-agent";
import { assertLoopbackEndpoints, resolveAgentDeployMode } from "@buydy/se-agent-profile";
import { ensureOllamaReady } from "@buydy/se-ollama";
import { agentApiHeaders } from "../security/agentApiHeaders.js";
import { recoverIbkrGatewaySession } from "../security/recoverIbkrGatewaySession.js";
import { verifyLocalLoopbackSocketBindings } from "../deploy/releaseLocalMac.js";

const DEFAULT_STOCKS_API_URL = "http://127.0.0.1:3001";
const LOCAL_LLM_PROVIDERS = new Set(["ollama", "local"]);

/**
 * The SSH tunnel and the loopback check run only for the real API provider.
 * Throws when a guarded port listens beyond loopback (hard rule 11).
 */
export function ensureCycleTransport(options, env) {
  if (options.dataProvider) return null;
  const mode = resolveAgentDeployMode(env);
  if (mode === "customer") {
    assertLoopbackEndpoints(env);
    return {
      enabled: false,
      reason: "customer_mode",
      apiBaseUrl: env.STOCKS_API_URL,
    };
  }
  verifyLocalLoopbackSocketBindings();
  return {
    enabled: true,
    apiBaseUrl: env.STOCKS_API_URL || DEFAULT_STOCKS_API_URL,
  };
}

/** Start the local Ollama daemon and model when no injected model client is used. */
export async function ensureLocalModel(options, env, securityPosture) {
  if (options.completeMessages || !LOCAL_LLM_PROVIDERS.has(securityPosture.llmProvider)) return;
  const llmClient = resolveAgentLlmClient(env);
  await ensureOllamaReady({ baseUrl: llmClient.baseUrl, model: llmClient.model });
}

/** Buydy research API over the tunnel, unless a provider is injected. */
export function createCycleDataProvider(options, env, sshTunnel) {
  if (options.dataProvider) return options.dataProvider;
  const baseUrl =
    env.STOCKS_API_URL ||
    env.AGENT_STOCKS_API_URL ||
    sshTunnel?.apiBaseUrl ||
    DEFAULT_STOCKS_API_URL;
  return createApiDataProvider({ baseUrl, headers: agentApiHeaders(env) });
}

/**
 * IBKR positions read through a symbol repair: a repaired conid is remembered and the
 * positions are read again so the book carries Buydy symbols. Mutates `broker.getPositions`.
 */
function wrapIbkrPositionRepair(broker, dataProvider) {
  const readPositions = broker.getPositions.bind(broker);
  broker.getPositions = async () => {
    const rows = await readPositions();
    const repaired = await repairIbkrHeldSymbols(rows, dataProvider);
    if (!repaired.changed) return rows;
    for (const row of repaired.rows) {
      if (row.repairedFrom && row.conid) {
        broker.rememberInstrument(row.conid, row.buydySymbol);
      }
    }
    return readPositions();
  };
}

/**
 * The execution broker: injected, else from env (paper ledger or IBKR gateway).
 *
 * @returns {{ broker: object, brokerKind: string, brokerIsIbkr: boolean }}
 */
export function createCycleBroker(options, env, dataProvider) {
  const defaultLedgerPath = path.join(agentTraderLogDir(), "paper-ledger.json");
  const broker =
    options.broker ||
    resolveBrokerAdapter({
      env,
      ledgerFilePath: env.AGENT_PAPER_LEDGER_FILE || defaultLedgerPath,
      onUnauthorized: () => recoverIbkrGatewaySession({ env, logger }),
    });
  const brokerKind = String(broker.kind || "");
  const brokerIsIbkr = brokerKind.startsWith("ibkr-");
  if (
    brokerIsIbkr &&
    typeof broker.getPositions === "function" &&
    typeof broker.rememberInstrument === "function"
  ) {
    wrapIbkrPositionRepair(broker, dataProvider);
  }
  return { broker, brokerKind, brokerIsIbkr };
}

/** First state-machine events: paper book, or IBKR session up/down then prep. */
export function applySessionTrace(traderTrace, session) {
  if (session.broker !== "ibkr") {
    traderTrace.apply("paper_local");
    return;
  }
  traderTrace.apply(session.ready ? "session_ready" : "session_down");
  traderTrace.apply("prep");
}

/** IBKR readiness as reported in audit and result rows: a non-IBKR book is always ready. */
export function reportedIbkrReady(session) {
  return session.broker === "ibkr" ? session.ready : true;
}
