import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ownerBuydyConnected } from "../../src/ownerBuydyConnected.js";

test("the owner page reads its profile's env file and answers only yes or no", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-owner-env-"));
  const env = { AGENT_PROFILE: "live", BUYDY_AGENT_HOME: home };
  assert.equal(ownerBuydyConnected(env), false);
  fs.writeFileSync(path.join(home, ".env.dev"), "STOCKS_AGENT_SERVICE_TOKEN=dev\n");
  assert.equal(ownerBuydyConnected(env), false, "the live page never reads the dev file");
  fs.writeFileSync(path.join(home, ".env.production"), "STOCKS_AGENT_SERVICE_TOKEN=test\n");
  assert.equal(ownerBuydyConnected(env), true);
});
