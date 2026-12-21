import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readBook, writeBook } from "../../src/picksFile.js";
import { readTransactions, upsertTransaction } from "../../src/transactionsFile.js";
import { readOpenMarketBuyDayState, writeOpenMarketBuyDayState } from "../../src/openMarketBuyDayFile.js";

test("a torn book recovers the previous positions", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "book-prev-"));
  writeBook({ positions: [{ symbol: "AAA.US", qty: 2 }] }, dir);
  writeBook({ positions: [{ symbol: "BBB.US", qty: 3 }] }, dir);
  fs.writeFileSync(path.join(dir, "book.json"), "{", "utf8");
  assert.equal(readBook(dir).positions[0].symbol, "AAA.US");
});

test("an unreadable blotter is not replaced with a new row", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tx-prev-"));
  fs.writeFileSync(path.join(dir, "transactions.json"), "{", "utf8");
  const saved = upsertTransaction(
    { id: "1", symbol: "AAA.US", side: "BUY", status: "filled" },
    dir
  );
  assert.equal(saved, null);
  assert.equal(fs.readFileSync(path.join(dir, "transactions.json"), "utf8"), "{");
  assert.deepEqual(readTransactions(dir), []);
});

test("an unreadable open-market day file does not read as zero buys", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buyday-"));
  writeOpenMarketBuyDayState({ day: "2026-12-19", buys: [{ symbol: "AAA.US" }] }, dir);
  fs.writeFileSync(path.join(dir, "open-market-buys-day.json"), "{", "utf8");
  assert.throws(() => readOpenMarketBuyDayState(dir), /unreadable/);
});
