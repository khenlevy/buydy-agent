// Single job: let only one launcher run per install. The running launcher holds a local socket (a
// named pipe on Windows) and answers with its state. The system frees it when the process dies, so
// a crash or a reused process id can never keep the agent from starting. It is not a network port.
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { customerDataHome } from "@buydy/se-agent-profile";
import logger from "@buydy/se-logger";

export const LAUNCHER_STATE = Object.freeze({
  running: "running",
  stopping: "stopping",
  free: "free",
});

const ANSWER_MS = 2_000;
const RETRY_MS = 250;
/** Longer than a launcher takes to stop its worker (8 s, then a kill). */
const STOP_WAIT_MS = 40_000;

export function launcherLockPath(env = process.env, platform = process.platform) {
  const home = customerDataHome(env, platform);
  if (platform !== "win32") return path.join(home, "launcher.sock");
  const id = createHash("sha256").update(home).digest("hex").slice(0, 16);
  return `\\\\.\\pipe\\buydy-agent-${id}`;
}

/**
 * Ask who holds the lock. A holder that accepts but does not answer counts as running.
 * @returns {Promise<{ state: string, pid: number|null }>}
 */
export function probeLauncher(lockPath = launcherLockPath()) {
  return new Promise((resolve) => {
    let text = "";
    let connected = false;
    const socket = net.connect(lockPath);
    const finish = () => {
      socket.destroy();
      if (!connected) return resolve({ state: LAUNCHER_STATE.free, pid: null });
      const [state, pid] = text.trim().split(" ");
      resolve({
        state: state === LAUNCHER_STATE.stopping ? state : LAUNCHER_STATE.running,
        pid: Number(pid) || null,
      });
    };
    socket.setTimeout(ANSWER_MS, finish);
    socket.once("connect", () => {
      connected = true;
    });
    socket.on("data", (chunk) => {
      text += chunk;
    });
    socket.once("end", finish);
    socket.once("error", finish);
  });
}

function listen(lockPath, answer) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on("error", () => {
        // The asking process left before it read the answer; nothing depends on it.
      });
      socket.end(`${answer()}\n`);
    });
    server.once("error", reject);
    server.listen(lockPath, () => {
      server.unref();
      resolve(server);
    });
  });
}

/**
 * Take the lock. A running holder keeps it; one that is stopping (a restart) is waited for.
 *
 * @param {{ lockPath?: string, waitMs?: number }} [options]
 * @returns {Promise<{ held: true, stopping(): void, release(): Promise<void> } | { held: false, pid: number|null }>}
 */
export async function acquireLauncherLock({
  lockPath = launcherLockPath(),
  waitMs = STOP_WAIT_MS,
} = {}) {
  const isPipe = lockPath.startsWith("\\\\");
  if (!isPipe) fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const deadline = Date.now() + waitMs;
  let state = LAUNCHER_STATE.running;
  for (;;) {
    try {
      const server = await listen(lockPath, () => `${state} ${process.pid}`);
      return {
        held: true,
        stopping() {
          state = LAUNCHER_STATE.stopping;
        },
        release: () => new Promise((resolve) => server.close(() => resolve())),
      };
    } catch (err) {
      if (err?.code !== "EADDRINUSE") {
        // No socket could be made, which says nothing about another launcher. The login item still
        // runs one at a time, so the agent starts without the lock instead of not at all.
        logger.warn("[agent] launcher lock not available, starting without it", {
          action: "launcherLockUnavailable",
          reason: "lock_listen_failed",
          code: err?.code || null,
          error: err?.message || String(err),
        });
        return { held: true, stopping() {}, release: async () => {} };
      }
    }
    const holder = await probeLauncher(lockPath);
    if (holder.state === LAUNCHER_STATE.running) return { held: false, pid: holder.pid };
    if (Date.now() >= deadline) return { held: false, pid: holder.pid };
    if (holder.state === LAUNCHER_STATE.free && !isPipe) {
      // The socket file of a launcher that crashed: nobody listens on it.
      fs.rmSync(lockPath, { force: true });
    } else {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}
