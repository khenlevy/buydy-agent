import assert from "node:assert/strict";
import test from "node:test";
import { ownershipBlocksBuys } from "../../src/agentLoop/openMarketSettle.js";

const run = (managedSymbols) => ({ opts: { managedSymbols } });

test("no buy while the agent's theses cannot be read", async () => {
  const failing = run(async () => {
    throw new Error("HTTP 401");
  });
  assert.equal(await ownershipBlocksBuys(failing, ["AAA.US"], [{ symbol: "BBB.US" }]), true);
});

test("buys go ahead once ownership is known, or when every position is the agent's", async () => {
  assert.equal(
    await ownershipBlocksBuys(
      run(async () => new Set(["AAA.US"])),
      ["AAA.US"]
    ),
    false
  );
  assert.equal(
    await ownershipBlocksBuys(
      run(async () => null),
      []
    ),
    false
  );
  assert.equal(await ownershipBlocksBuys({ opts: {} }, []), false);
});
