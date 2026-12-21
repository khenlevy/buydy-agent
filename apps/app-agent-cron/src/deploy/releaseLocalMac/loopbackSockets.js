// Zero-inbound guard: every guarded agent/tunnel port must listen on loopback only (lsof check).

import { execFileSync } from "node:child_process";

/** Ollama, IBKR Gateway, Mongo SSH tunnel, Stocks API SSH tunnel. */
const GUARDED_PORTS = [11434, 5055, 27017, 3001];
const LOOPBACK_LISTEN_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/**
 * Splits `lsof -nP -iTCP:<port> -sTCP:LISTEN` output into listener lines and the
 * ones not bound to loopback. Anything other than 127.0.0.1 / [::1] counts as
 * exposed: `*`, `0.0.0.0`, `[::]`, or a LAN address such as `192.168.1.5`.
 *
 * @param {string} out
 * @param {number} port
 * @returns {{ listeners: string[], exposed: string[] }}
 */
export function classifyLsofListeners(out, port) {
  const listeners = [];
  const exposed = [];
  const suffix = `:${port}`;
  for (const raw of String(out || "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("COMMAND") || line.startsWith("ControlCe")) {
      continue;
    }
    const address = line
      .split(/\s+/)
      .find((token) => token.endsWith(suffix) && !token.includes("->"));
    if (!address) continue;
    listeners.push(line);
    const host = address.slice(0, -suffix.length);
    if (!LOOPBACK_LISTEN_HOSTS.has(host)) exposed.push(line);
  }
  return { listeners, exposed };
}

/**
 * Windows has no lsof: `netstat -ano -p TCP` lines in LISTENING state for `port`. The local address
 * is the first token ending in `:port`, so `classifyLsofListeners` reads them as is.
 *
 * @param {string} out full netstat output
 * @param {number} port
 */
export function netstatListenLines(out, port) {
  const suffix = `:${port}`;
  return String(out || "")
    .split(/\r?\n/)
    .filter((line) => /\bLISTENING\b/.test(line))
    .filter((line) => line.trim().split(/\s+/)[1]?.endsWith(suffix))
    .join("\n");
}

function readNetstatListen(port) {
  try {
    const out = execFileSync("netstat", ["-ano", "-p", "TCP"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    return netstatListenLines(out, port);
  } catch (error) {
    const err = new Error(
      "Security check failed: netstat did not run, so loopback bindings cannot be verified."
    );
    err.code = "SOCKET_CHECK_UNAVAILABLE";
    err.cause = error;
    throw err;
  }
}

/** Raw LISTEN output for `port`; "" when nothing listens. Throws SOCKET_CHECK_UNAVAILABLE without lsof. */
function readLsofListen(port) {
  if (process.platform === "win32") return readNetstatListen(port);
  try {
    return execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
      timeout: 3000,
    });
  } catch (error) {
    // lsof exits 1 when nothing listens on the port. A missing lsof must not pass silently.
    if (error?.code === "ENOENT") {
      const err = new Error(
        "Security check failed: lsof is not available, so loopback bindings cannot be verified."
      );
      err.code = "SOCKET_CHECK_UNAVAILABLE";
      throw err;
    }
    return typeof error?.stdout === "string" ? error.stdout : "";
  }
}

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
    const { listeners, exposed } = classifyLsofListeners(readLsofListen(port), port);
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
