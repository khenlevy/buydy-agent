import assert from "node:assert/strict";
import test from "node:test";
import { pingMongo } from "../../src/index.js";

test("a closed port is not reachable", async () => {
  const up = await pingMongo("mongodb://127.0.0.1:1/buydy_agent", 200);
  assert.equal(up, false);
});
