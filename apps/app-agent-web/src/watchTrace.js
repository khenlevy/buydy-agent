#!/usr/bin/env node
// Own process for the trace page. The cron starts this; it does not import this app.
import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "@buydy/se-agent";
import { renderAgentTrace } from "./renderAgentTrace.js";

const logDir = agentTraderLogDir();
fs.mkdirSync(logDir, { recursive: true });

const lockPath = path.join(logDir, ".trace-ui.lock");

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

if (fs.existsSync(lockPath)) {
  const pid = Number(fs.readFileSync(lockPath, "utf8"));
  if (pidAlive(pid)) process.exit(0);
  fs.unlinkSync(lockPath);
}

fs.writeFileSync(lockPath, String(process.pid));

function releaseLock() {
  try {
    if (fs.readFileSync(lockPath, "utf8").trim() === String(process.pid)) {
      fs.unlinkSync(lockPath);
    }
  } catch {
    /* lock already gone */
  }
}

process.on("exit", releaseLock);
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

let timer = null;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      renderAgentTrace(logDir);
    } catch {
      /* trace page is best-effort */
    }
  }, 150);
}

schedule();
try {
  fs.watch(logDir, { persistent: true }, schedule);
} catch {
  /* the first render still ran */
}
