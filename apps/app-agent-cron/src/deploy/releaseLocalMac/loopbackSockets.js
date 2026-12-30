// Zero-inbound guard: every guarded agent/tunnel port must listen on loopback only.

import { classifyListeners, readListeningSockets } from "@buydy/se-ibkr";

/** Ollama, IBKR Gateway, Mongo SSH tunnel, Stocks API SSH tunnel. */
const GUARDED_PORTS = [11434, 5055, 27017, 3001];

/**
 * Verifies that all local agent & tunnel ports (`11434` Ollama, `5055` IBKR Gateway,
 * `27017` Mongo SSH tunnel, `3001` Stocks API SSH tunnel) are bound strictly to
 * `127.0.0.1` / `[::1]` and NEVER exposed on wildcard `*:PORT` or `0.0.0.0:PORT`.
 * Throws `WILDCARD_PORT_EXPOSURE` otherwise.
 */
export function verifyLocalLoopbackSocketBindings() {
  const guardedPorts = [...GUARDED_PORTS];
  const allListeners = [];
  const wildcardExposures = [];

  for (const port of guardedPorts) {
    const { listeners, exposed } = classifyListeners(readListeningSockets(port), port);
    allListeners.push(...listeners);
    wildcardExposures.push(...exposed);
  }

  if (wildcardExposures.length > 0) {
    const err = new Error(
      `Security check failed: local agent/gateway port is listening beyond loopback:\n${wildcardExposures.join("\n")}`
    );
    err.code = "WILDCARD_PORT_EXPOSURE";
    throw err;
  }

  return { ok: true, guardedPorts, listeners: allListeners };
}
