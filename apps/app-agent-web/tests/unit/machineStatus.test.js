import assert from "node:assert/strict";
import test from "node:test";
import {
  isAgentProcess,
  macUsedMemBytes,
  readMachineStatus,
} from "../../src/machineStatus.js";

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

test("used memory is app, wired and compressed pages, without the file cache", () => {
  const vmStat = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    25306.
Pages inactive:                               154003.
Pages wired down:                             208620.
Anonymous pages:                              213133.
Pages stored in compressor:                   883917.
Pages occupied by compressor:                 459700.`;
  assert.equal(macUsedMemBytes(vmStat), (208620 + 213133 + 459700) * 16384);
  assert.equal(macUsedMemBytes(""), null);
});

test("only the agent's own programs count as the agent", () => {
  const code = "/Users/me/.buydy-agent/releases/abc";
  assert.ok(
    isAgentProcess(
      "/opt/bin/node /Users/me/.buydy-agent/current/launcher.mjs",
      code,
    ),
  );
  assert.ok(
    isAgentProcess(
      `${code}/apps/app-agent-cron/assets/tray_darwin_release`,
      code,
    ),
  );
  assert.equal(
    isAgentProcess(
      "/bin/zsh -c node x; tail /Users/me/.buydy-agent/a.log",
      code,
    ),
    false,
  );
  assert.equal(
    isAgentProcess(
      "/opt/bin/node /Users/me/repo/apps/app-agent-web/x.js",
      code,
    ),
    false,
  );
});
