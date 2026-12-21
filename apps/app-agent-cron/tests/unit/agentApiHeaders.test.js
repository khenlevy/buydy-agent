import assert from "node:assert/strict";
import { test } from "node:test";
import { agentApiHeaders } from "../../src/security/agentApiHeaders.js";

test("the user agent token is sent ahead of the shared service token", () => {
  const headers = agentApiHeaders({
    STOCKS_AGENT_ACCESS_TOKEN: "bdy_agt_user",
    STOCKS_AGENT_SERVICE_TOKEN: "service-token",
  });
  assert.equal(headers.authorization, "Bearer bdy_agt_user");
});
