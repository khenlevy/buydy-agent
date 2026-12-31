import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ensureIbkrGatewayProcessRunning } from "../../src/index.js";
import { stopLaunchedGateway } from "../../src/gateway/gatewayProcess.js";
import { lsofFailureOutput } from "../../src/shared/listeningSockets.js";

const posixOnly = { skip: process.platform === "win32" };

test("a port check that timed out or is missing is unknown, not a free port", () => {
  const unavailable = { code: "SOCKET_CHECK_UNAVAILABLE" };
  assert.throws(
    () => lsofFailureOutput({ code: "ETIMEDOUT", status: null, stdout: "" }),
    unavailable
  );
  assert.throws(() => lsofFailureOutput({ code: "ENOENT" }), unavailable);
  assert.equal(lsofFailureOutput({ status: 1, stdout: "" }), "");
});

test("no gateway is started while the port cannot be read", posixOnly, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ibkr-dup-"));
  const savedPath = process.env.PATH;
  try {
    process.env.PATH = home; // no lsof here
    const installDir = path.join(home, "gateway");
    const result = await ensureIbkrGatewayProcessRunning({
      installDir,
      logDir: path.join(home, "logs"),
    });
    assert.equal(result.started, false);
    assert.equal(result.reason, "socket_check_unavailable");
    assert.equal(fs.existsSync(installDir), false);
  } finally {
    process.env.PATH = savedPath;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("stopping an earlier start ends the script and its child", posixOnly, async () => {
  const child = spawn("sh", ["-c", "sleep 60 & echo $!; wait"], {
    detached: true,
    stdio: ["ignore", "pipe", "ignore"],
  });
  const [line] = await once(child.stdout, "data");
  const innerPid = Number(String(line).trim());
  assert.equal(stopLaunchedGateway(child), true);
  await once(child, "exit");
  let alive = true;
  for (let i = 0; i < 40 && alive; i += 1) {
    try {
      process.kill(innerPid, 0);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } catch {
      alive = false;
    }
  }
  assert.equal(alive, false);
  assert.equal(stopLaunchedGateway(child), false);
  assert.equal(stopLaunchedGateway(null), false);
});
