#!/usr/bin/env node
// The owner's trace process. The cron starts this; it does not import this app. It serves the same
// agent page as a client install, without the client controls.
import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "@buydy/se-agent";
import { ownerBuydyConnected } from "./ownerBuydyConnected.js";
import { listenAgentServer } from "./agentServer.js";
import { startTraceRenderer } from "./traceRenderer.js";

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

startTraceRenderer(logDir);
listenAgentServer({ controls: false, logDir, buydyConnected: ownerBuydyConnected }).catch((err) => {
  // Another trace process holds the port. The page still renders to disk.
  process.stderr.write(`trace server not started: ${err?.code || err?.message || err}\n`);
});
