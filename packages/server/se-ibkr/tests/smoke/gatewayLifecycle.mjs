// Runs the real IBKR gateway once: download, start, loopback check, login page, stop.
// Nothing signs in and no account is used. CI runs it on macOS and Windows.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildIbkrGatewayLoginUrl,
  classifyListeners,
  ibkrLoopbackFetch,
  readListeningSockets,
  startIbkrGatewayProcess,
  stopIbkrGatewayProcess,
} from "../../src/index.js";

const PORT = 5055;
// A space in the path, as in `C:\Users\First Last`.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy gateway "));
const installDir = path.join(home, ".ibkr-gateway");
const logDir = path.join(home, "logs");
const readPort = () => classifyListeners(readListeningSockets(PORT), PORT);

try {
  const started = await startIbkrGatewayProcess({ installDir, logDir });
  assert.equal(started.running, true, "the gateway is listening");
  const { listeners, exposed } = readPort();
  process.stdout.write(`${listeners.join("\n")}\n`);
  assert.ok(listeners.length > 0);
  assert.deepEqual(exposed, [], "the gateway is on loopback only");
  const login = await ibkrLoopbackFetch(
    buildIbkrGatewayLoginUrl().replace("localhost", "127.0.0.1")
  );
  process.stdout.write(`login page HTTP ${login.status}\n`);
  assert.equal(login.status, 200);
  assert.ok(stopIbkrGatewayProcess().killedPids.length > 0);
  await new Promise((resolve) => setTimeout(resolve, 3000));
  assert.equal(readPort().listeners.length, 0, "the gateway stopped");
  process.stdout.write("gateway lifecycle ok\n");
} catch (error) {
  for (const name of fs.existsSync(logDir) ? fs.readdirSync(logDir) : []) {
    process.stdout.write(
      `--- ${name}\n${fs.readFileSync(path.join(logDir, name), "utf8").slice(-6000)}\n`
    );
  }
  for (const name of ["run.sh", "run.bat"]) {
    const file = path.join(installDir, "bin", name);
    if (fs.existsSync(file))
      process.stdout.write(`--- ${name}\n${fs.readFileSync(file, "utf8")}\n`);
  }
  stopIbkrGatewayProcess();
  throw error;
}
