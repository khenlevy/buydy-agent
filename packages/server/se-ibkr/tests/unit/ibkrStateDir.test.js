import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { defaultIbkrStateDir } from "../../src/ibkrStateDir.js";

test("an installed agent keeps IBKR state in its data home, a checkout in its own logs", () => {
  const home = path.join("/home", "data");
  assert.equal(
    defaultIbkrStateDir({ BUYDY_AGENT_HOME: home }),
    path.join(home, "logs", "agent-trader")
  );
  const checkout = defaultIbkrStateDir({});
  assert.ok(checkout.endsWith(path.join("logs", "agent-trader")));
});
