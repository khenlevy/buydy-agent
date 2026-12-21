import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runningUnderTest } from "@buydy/se-agent";

/** Same label as `apps/app-agent-web/deployConfig.js`. The page's own launchd job. */
const TRACE_LAUNCHD_LABEL = "co.buydy.app-agent-web";

function traceLaunchdLoaded() {
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  if (uid === null) return false;
  try {
    execFileSync("launchctl", ["print", `gui/${uid}/${TRACE_LAUNCHD_LABEL}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const TRACE_SCRIPT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../app-agent-web/src/watchTrace.js"
);

let started = false;

/**
 * Start the trace page as its own process. The cron does not import the page.
 * A second start is a no-op; the page keeps the single listener with a lock file.
 */
export function ensureTraceUi() {
  // A client install's agent server already serves and renders the page on the same port.
  if (
    String(process.env.AGENT_DEPLOY_MODE || "")
      .trim()
      .toLowerCase() === "customer"
  )
    return;
  if (started || runningUnderTest() || traceLaunchdLoaded()) return;
  started = true;
  if (!fs.existsSync(TRACE_SCRIPT)) return;
  const child = spawn(process.execPath, [TRACE_SCRIPT], {
    detached: true,
    stdio: "ignore",
    env: process.env,
  });
  child.on("error", () => {
    /* the page is best-effort; the cycle does not depend on it */
  });
  child.unref();
}
