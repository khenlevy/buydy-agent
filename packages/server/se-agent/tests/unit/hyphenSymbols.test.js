import assert from "node:assert/strict";
import test from "node:test";
import { symbolsInText } from "../../src/agent/decisionValidator.js";

test("a share class keeps its hyphen instead of reading as another ticker", () => {
  assert.deepEqual(symbolsInText("HUSQ-B.ST and BCE-PI.TO beat 0QYI.LSE."), [
    "HUSQ-B.ST",
    "BCE-PI.TO",
    "0QYI.LSE",
  ]);
});
