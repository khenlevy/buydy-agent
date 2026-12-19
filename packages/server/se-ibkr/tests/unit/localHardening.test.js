import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildLockedIbkrGatewayConfYaml,
  ibkrGatewayCorsOriginPattern,
  pruneIbkrSelfHealLogs,
} from "../../src/index.js";

test("gateway CORS only admits its own localhost origin", () => {
  const re = new RegExp(`^${ibkrGatewayCorsOriginPattern(5055)}$`);
  assert.ok(re.test("https://localhost:5055"));
  assert.ok(re.test("https://127.0.0.1:5055"));
  assert.ok(!re.test("https://evil.example"));
  assert.ok(!re.test("https://localhost:5055.evil.example"));
  assert.ok(!re.test("http://localhost:5055"));
  assert.ok(!re.test("https://127x0x0x1:5055"));
  const yaml = buildLockedIbkrGatewayConfYaml();
  assert.ok(yaml.includes('origin.allowed: "https://(localhost|127[.]0[.]0[.]1):5055"'));
  assert.ok(!yaml.includes('origin.allowed: "*"'));
});

test("self-heal logs keep the newest three day files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "heal-logs-"));
  for (const d of ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]) {
    fs.writeFileSync(path.join(dir, `ibkr-self-heal-${d}.log`), "x\n");
  }
  fs.writeFileSync(path.join(dir, "agent-trader-2026-11-01.log"), "keep\n");
  const deleted = pruneIbkrSelfHealLogs(dir, 3);
  assert.deepEqual(deleted.sort(), [
    "ibkr-self-heal-2026-11-30.log",
    "ibkr-self-heal-2026-12-01.log",
  ]);
  assert.ok(fs.existsSync(path.join(dir, "agent-trader-2026-11-01.log")));
  assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith("ibkr-self-heal-")).length, 3);
});
