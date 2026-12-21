import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkForUpdate } from "../../src/checkForUpdate.js";
import { stageRelease } from "../../src/stageRelease.js";
import {
  pruneReleases,
  rollbackCurrent,
  swapCurrent,
} from "../../src/swapCurrent.js";
import {
  customerCurrentPath,
  customerReleaseDir,
} from "@buydy/se-agent-profile";

function tempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-update-"));
  return { BUYDY_AGENT_INSTALL: root };
}

test("checkForUpdate compares the manifest sha with current", async () => {
  const env = tempEnv();
  const current = customerReleaseDir("oldsha", env);
  fs.mkdirSync(current, { recursive: true });
  fs.writeFileSync(path.join(current, ".buydy-source-sha"), "oldsha\n");
  swapCurrent(current, env);
  const result = await checkForUpdate({
    env,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ sha: "newsha", notes: "next" }),
    }),
  });
  assert.equal(result.currentSha, "oldsha");
  assert.equal(result.updateAvailable, true);
});

test("stageRelease extracts, verifies sha, and swap/rollback/prune keep data alone", async () => {
  const env = tempEnv();
  const data = path.join(env.BUYDY_AGENT_INSTALL, "data");
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, ".env"), "KEEP=1\n");

  const oldDir = await stageRelease({
    env,
    sha: "oldsha",
    install: false,
    extractTo: async (dest) => {
      fs.writeFileSync(path.join(dest, ".buydy-source-sha"), "oldsha\n");
      fs.writeFileSync(path.join(dest, "package.json"), "{}\n");
    },
  });
  const newDir = await stageRelease({
    env,
    sha: "newsha",
    install: false,
    extractTo: async (dest) => {
      fs.writeFileSync(path.join(dest, ".buydy-source-sha"), "newsha\n");
      fs.writeFileSync(path.join(dest, "package.json"), "{}\n");
    },
  });
  swapCurrent(oldDir, env);
  swapCurrent(newDir, env);
  assert.equal(
    fs.realpathSync(customerCurrentPath(env)),
    fs.realpathSync(newDir),
  );
  rollbackCurrent(oldDir, env);
  assert.equal(
    fs.realpathSync(customerCurrentPath(env)),
    fs.realpathSync(oldDir),
  );
  pruneReleases(["oldsha"], env);
  assert.equal(fs.existsSync(newDir), false);
  assert.equal(fs.readFileSync(path.join(data, ".env"), "utf8"), "KEEP=1\n");
});
