import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createIbkrBrokerAdapter } from "../../src/index.js";

describe("onUnauthorized callback failures", () => {
  it("a rejecting onUnauthorized callback does not cause an unhandled rejection", async () => {
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      let calls = 0;
      const adapter = createIbkrBrokerAdapter({
        env: {},
        accountId: "DU1234567",
        tradingMode: "paper",
        fetchFn: async () => ({
          ok: false,
          status: 401,
          text: async () => "{}",
        }),
        onUnauthorized: async () => {
          calls += 1;
          throw new Error("recover exploded");
        },
      });
      await assert.rejects(() => adapter.getAccountSummary(), /401/);
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(calls, 1);
      assert.deepEqual(
        unhandled.map((r) => r?.message),
        []
      );
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });
});
