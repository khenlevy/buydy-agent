import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CONTRACT_COOLDOWN_MS,
  activeContractCooldown,
  contractCooldownSymbols,
  recordContractNoMatch,
} from "../../src/decisions/contractCooldown.js";
import { openMarketBuyPlan } from "../../src/decisions/openMarketBuy.js";

const NOW = new Date("2026-12-16T14:30:00.000Z");

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "contract-cooldown-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("a name IBKR does not list waits 14 days, then is tried again", (t) => {
  const dir = tempDir(t);
  recordContractNoMatch({ symbol: "nike34.sa", cause: "ibkr_contract_no_match", now: NOW, dir });
  recordContractNoMatch({
    symbol: "FSE.F",
    cause: "ibkr_contract_pinned_elsewhere",
    now: NOW,
    dir,
  });
  assert.deepEqual([...contractCooldownSymbols(NOW, { dir })].sort(), ["FSE.F", "NIKE34.SA"]);
  assert.equal(activeContractCooldown("NIKE34.SA", NOW, { dir }).reason, "ibkr_contract_no_match");
  const after = new Date(NOW.getTime() + CONTRACT_COOLDOWN_MS + 1);
  assert.equal(activeContractCooldown("NIKE34.SA", after, { dir }), null);
});

test("a gateway error does not keep a name out", (t) => {
  const dir = tempDir(t);
  for (const cause of ["ibkr_contract_lookup_error", "ibkr_lot_rules_unavailable", null]) {
    assert.equal(recordContractNoMatch({ symbol: "SIE.XETRA", cause, now: NOW, dir }), null);
  }
  assert.equal(contractCooldownSymbols(NOW, { dir }).size, 0);
});

test("the buy plan skips a name IBKR does not list", (t) => {
  const dir = tempDir(t);
  const rows = [
    { symbol: "NIKE34.SA", type: "stock" },
    { symbol: "VALE3.SA", type: "stock" },
  ];
  const seen = () => {
    const plan = openMarketBuyPlan(rows, NOW, { cooldownDir: dir });
    return Object.values(plan)
      .flat()
      .map((item) => item.symbol)
      .sort();
  };
  assert.deepEqual(seen(), ["NIKE34.SA", "VALE3.SA"]);
  recordContractNoMatch({ symbol: "NIKE34.SA", cause: "ibkr_contract_no_match", now: NOW, dir });
  assert.deepEqual(seen(), ["VALE3.SA"]);
});
