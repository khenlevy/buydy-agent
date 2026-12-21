import assert from "node:assert/strict";
import test from "node:test";
import { readMachineStatus } from "../../src/machineStatus.js";

test("machine status reports system memory, the agent's processes and Ollama without throwing", async () => {
  const status = await readMachineStatus({
    env: { OLLAMA_BASE_URL: "http://127.0.0.1:1" },
    timeoutMs: 200,
  });
  assert.ok(status.system.totalMemBytes > 0);
  assert.ok(status.system.cpus > 0);
  assert.equal(typeof status.agent.rssBytes, "number");
  assert.equal(typeof status.ollama.cpuPct, "number");
  assert.deepEqual(status.models, []);
});
