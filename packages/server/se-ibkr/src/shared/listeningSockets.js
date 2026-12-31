import { execFileSync } from "node:child_process";

const LOOPBACK_LISTEN_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

function socketCheckUnavailable(tool, cause) {
  const err = new Error(
    `Security check failed: ${tool} did not run, so loopback bindings cannot be verified.`
  );
  err.code = "SOCKET_CHECK_UNAVAILABLE";
  err.cause = cause;
  return err;
}

/**
 * Listening rows for `port` in `netstat -ano -p TCP` output (Windows has no lsof). A listening
 * row has a foreign address with port 0; the state word itself is translated on non-English
 * Windows, so it is not read.
 *
 * @param {string} out full netstat output
 * @param {number|string} port
 */
export function netstatListenLines(out, port) {
  return String(out || "")
    .split(/\r?\n/)
    .filter((line) => {
      const [proto, local, foreign] = line.trim().split(/\s+/);
      return proto === "TCP" && local?.endsWith(`:${port}`) && foreign?.endsWith(":0");
    })
    .join("\n");
}

function readNetstat(port) {
  try {
    const out = execFileSync("netstat", ["-ano", "-p", "TCP"], {
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
    });
    return netstatListenLines(out, port);
  } catch (error) {
    throw socketCheckUnavailable("netstat", error);
  }
}

/**
 * Raw listener rows for a TCP port on this computer, "" when nothing listens. Throws
 * `SOCKET_CHECK_UNAVAILABLE` when the system tool is missing or timed out.
 *
 * @param {number|string} port
 */
export function readListeningSockets(port) {
  if (process.platform === "win32") return readNetstat(port);
  try {
    return execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
      timeout: 3000,
    });
  } catch (error) {
    return lsofFailureOutput(error);
  }
}

/**
 * lsof exits 1 when nothing listens on the port. No exit code means it is missing or was stopped
 * by the timeout, so the port is unknown, not free.
 *
 * @param {{ status?: number|null, stdout?: string }} error
 */
export function lsofFailureOutput(error) {
  if (typeof error?.status !== "number") throw socketCheckUnavailable("lsof", error);
  return typeof error.stdout === "string" ? error.stdout : "";
}

/**
 * Splits `readListeningSockets` output into listener rows and the ones not bound to loopback.
 * Anything other than 127.0.0.1 / [::1] counts as exposed: `*`, `0.0.0.0`, `[::]`, or a LAN
 * address such as `192.168.1.5`.
 *
 * @param {string} out
 * @param {number|string} port
 * @returns {{ listeners: string[], exposed: string[] }}
 */
export function classifyListeners(out, port) {
  const listeners = [];
  const exposed = [];
  const suffix = `:${port}`;
  for (const raw of String(out || "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("COMMAND") || line.startsWith("ControlCe")) continue;
    const address = line
      .split(/\s+/)
      .find((token) => token.endsWith(suffix) && !token.includes("->"));
    if (!address) continue;
    listeners.push(line);
    if (!LOOPBACK_LISTEN_HOSTS.has(address.slice(0, -suffix.length))) exposed.push(line);
  }
  return { listeners, exposed };
}

/** Process ids of listener rows: the last netstat column, the second lsof column. */
export function listenerPids(listeners) {
  const pids = listeners.map((line) => {
    const cells = line.trim().split(/\s+/);
    return Number(cells[0] === "TCP" ? cells.at(-1) : cells[1]);
  });
  return [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))];
}
