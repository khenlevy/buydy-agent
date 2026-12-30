import assert from "node:assert/strict";
import test from "node:test";
import { assertCustomerPreflight } from "../../src/customerPreflight.js";

test("customer preflight passes when nothing listens on port 27017", async () => {
  await assertCustomerPreflight(
    {
      STOCKS_API_URL: "https://app.buydy.co",
      OLLAMA_BASE_URL: "http://127.0.0.1:11434",
      IBKR_GATEWAY_URL: "https://127.0.0.1:5055",
    },
    {
      nodeMajor: 24,
      readHealth: async () => ({
        hostedApi: true,
        ollama: true,
        ollamaModel: true,
        ibkrGateway: true,
        ibkrLoggedIn: false,
      }),
    }
  );
});
