import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ensureCustomerRuntime } from "../../src/customerRuntime.js";

test("start reuses Ollama and the gateway when they are already up", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-runtime-"));
  const calls = [];
  const result = await ensureCustomerRuntime(
    {},
    {
      dataHome: home,
      installHome: home,
      ensureOllamaInstalled: () => {
        calls.push("ollama-bin");
        return "/usr/local/bin/ollama";
      },
      ensureOllamaReady: async () => {
        calls.push("ollama");
      },
      ensureGateway: async () => {
        calls.push("gateway");
        return { running: true };
      },
    }
  );
  assert.deepEqual(calls, ["ollama-bin", "ollama", "gateway"]);
  assert.equal(result.gateway, true);
});

test("a gateway that does not start stops the launch", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-runtime-"));
  await assert.rejects(
    () =>
      ensureCustomerRuntime(
        {},
        {
          dataHome: home,
          installHome: home,
          ensureOllamaInstalled: () => "ollama",
          ensureOllamaReady: async () => {},
          ensureGateway: async () => ({ running: false }),
        }
      ),
    /IBKR gateway did not start/
  );
});
