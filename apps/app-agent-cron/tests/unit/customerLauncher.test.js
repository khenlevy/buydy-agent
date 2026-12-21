import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { bootstrapCustomerInstall } from "../../src/customerBootstrap.js";
import { swapCurrent } from "@buydy/se-agent-update";

test("bootstrap seeds a release and a current swap leaves data/.env alone", () => {
  const clone = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-clone-"));
  const install = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-install-"));
  fs.writeFileSync(path.join(clone, ".buydy-source-sha"), "abc123\n");
  fs.writeFileSync(path.join(clone, "package.json"), "{}\n");
  fs.writeFileSync(path.join(clone, ".env"), "FROM_CLONE=1\n");
  fs.mkdirSync(path.join(clone, "node_modules"));
  const env = { BUYDY_AGENT_INSTALL: install };
  const boot = bootstrapCustomerInstall(clone, env, { install: false });
  assert.equal(boot.sha, "abc123");
  assert.equal(
    fs.readFileSync(path.join(boot.data, ".env"), "utf8"),
    "FROM_CLONE=1\n",
  );
  fs.writeFileSync(path.join(boot.data, ".env"), "KEEP=1\n");
  swapCurrent(boot.release, env);
  assert.equal(
    fs.readFileSync(path.join(boot.data, ".env"), "utf8"),
    "KEEP=1\n",
  );
});
