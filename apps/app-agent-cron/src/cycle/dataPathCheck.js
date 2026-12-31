import net from "node:net";
import { httpAgentState, reconnectAgentDataPath } from "@buydy/se-agent";
import logger from "@buydy/se-logger";

const CONNECT_TIMEOUT_MS = 2_000;

function loopbackPortAnswers(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (answers) => {
      socket.destroy();
      resolve(answers);
    };
    socket.setTimeout(CONNECT_TIMEOUT_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** Mongo and the stocks API, on the local ends of the tunnel. */
function dataPathPorts(env) {
  const api = new URL(env.STOCKS_API_URL || "http://127.0.0.1:3001");
  return [Number(env.MONGO_PORT) || 27017, Number(api.port) || 3001];
}

/**
 * Reopen the tunnel before a cycle reads anything when an end of it does not answer. It used to
 * be reopened only after a failed research tool, so a cycle that failed on its first database
 * read never got there: on 2026-12-30 14:47-15:53Z every cycle failed and no holding had its
 * stop checked until a restart. A failed reopen is logged; the cycle then fails as before and
 * the next one tries again.
 *
 * @returns {Promise<{ down: number[], restored: boolean }>}
 */
export async function restoreDataPath(
  env,
  { portAnswers = loopbackPortAnswers, reconnect = reconnectAgentDataPath } = {}
) {
  // A client install talks to the API over https: there is no tunnel to reopen.
  if (httpAgentState()) return { down: [], restored: false };
  const ports = dataPathPorts(env);
  const answers = await Promise.all(ports.map((port) => portAnswers(port)));
  const down = ports.filter((_, index) => !answers[index]);
  if (!down.length) return { down, restored: false };
  try {
    const report = await reconnect();
    const restored = Boolean(report?.mongoTunnel?.listening && report?.apiTunnel?.listening);
    const log = restored ? logger.business : logger.warn;
    log.call(logger, "[agent] data tunnel was down before the cycle", {
      action: "agentDataPathRestore",
      reason: restored ? "tunnel_reopened" : "tunnel_still_down",
      ports: down,
    });
    return { down, restored };
  } catch (error) {
    logger.warn("[agent] data tunnel was down before the cycle", {
      action: "agentDataPathRestore",
      reason: error?.reason || "tunnel_reopen_failed",
      ports: down,
      error: error?.message || String(error),
    });
    return { down, restored: false };
  }
}
