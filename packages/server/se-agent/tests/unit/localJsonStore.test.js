import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendJsonl,
  capJsonl,
  inspectLocalSafetyState,
  readJsonState,
  readJsonl,
  repairJsonlTail,
  writeJsonAtomic,
} from "../../src/store/localJsonStore.js";
import { agentTraderLogDir } from "../../src/decisions/agentLogDir.js";
import { claimBuyIntent } from "../../src/decisions/orderIntent.js";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "local-json-"));
}

describe("local JSON store", () => {
  it("keeps the previous copy and recovers it when the live file is torn", () => {
    const dir = tempDir();
    const file = path.join(dir, "book.json");
    writeJsonAtomic(file, { positions: [{ symbol: "AAA.US" }] }, { keepPrev: true });
    writeJsonAtomic(file, { positions: [{ symbol: "BBB.US" }] }, { keepPrev: true });
    fs.writeFileSync(file, "{", "utf8");
    const state = readJsonState(file, { recoverPrev: true });
    assert.equal(state.status, "recovered");
    assert.equal(state.value.positions[0].symbol, "AAA.US");
  });

  it("does not treat an unreadable file as empty", () => {
    const dir = tempDir();
    const file = path.join(dir, "pending-orders.json");
    fs.writeFileSync(file, "nope", "utf8");
    const state = readJsonState(file, { recoverPrev: true });
    assert.equal(state.status, "unreadable");
    assert.equal(state.value, null);
  });

  it("drops a torn JSONL tail and skips a bad complete line", () => {
    const dir = tempDir();
    const file = path.join(dir, "rows.jsonl");
    fs.writeFileSync(file, '{"a":1}\nnot-json\n{"a":2', "utf8");
    assert.equal(repairJsonlTail(file), true);
    assert.deepEqual(
      readJsonl(file).map((row) => row.a),
      [1]
    );
    appendJsonl(file, { a: 3 });
    assert.deepEqual(
      readJsonl(file).map((row) => row.a),
      [1, 3]
    );
  });

  it("caps a JSONL file on a line boundary", () => {
    const dir = tempDir();
    const file = path.join(dir, "rows.jsonl");
    for (let i = 0; i < 20; i += 1) appendJsonl(file, { i, pad: "xxxxxxxxxx" });
    assert.equal(capJsonl(file, 80), true);
    const rows = readJsonl(file);
    assert.ok(rows.length > 0);
    assert.ok(rows.length < 20);
    assert.equal(rows[rows.length - 1].i, 19);
  });

  it("refuses safety when a must-survive file cannot be recovered", () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, "book.json"), "{", "utf8");
    const result = inspectLocalSafetyState(dir);
    assert.equal(result.ok, false);
    assert.ok(result.reasons.includes("local_state_unreadable"));
    assert.deepEqual(result.unreadable, ["book.json"]);
  });

  it("refuses a buy when pending orders cannot be read", async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, "pending-orders.json"), "{", "utf8");
    const claim = await claimBuyIntent("AAA.US", new Date("2026-12-19T15:00:00Z"), { dir });
    assert.equal(claim.ok, false);
    assert.equal(claim.reason, "LOCAL_STATE_UNREADABLE");
  });

  it("resolves the log dir from the agent home, not a missing cwd folder", () => {
    const prev = process.env.AGENT_AUDIT_LOG_DIR;
    delete process.env.AGENT_AUDIT_LOG_DIR;
    try {
      const dir = agentTraderLogDir();
      assert.equal(dir.endsWith(path.join("logs", "agent-trader")), true);
      assert.equal(dir.includes(`${path.sep}logs${path.sep}agent-trader`), true);
    } finally {
      if (prev == null) delete process.env.AGENT_AUDIT_LOG_DIR;
      else process.env.AGENT_AUDIT_LOG_DIR = prev;
    }
  });
});
