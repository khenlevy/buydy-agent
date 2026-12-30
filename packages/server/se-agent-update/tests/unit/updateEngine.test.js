import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { checkForUpdate } from "../../src/checkForUpdate.js";
import { stageRelease } from "../../src/stageRelease.js";
import { linkWorkspaces, packRelease } from "../../src/releaseArchive.js";
import { releaseAssetFor, releaseAssetName, sha256OfFile } from "../../src/releaseAssets.js";
import { pruneReleases, rollbackCurrent, swapCurrent } from "../../src/swapCurrent.js";
import { customerCurrentPath, customerReleaseDir } from "@buydy/se-agent-profile";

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

/** An installed release tree with one workspace, packed by the real packer. */
function buildRelease(sha) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-src-"));
  fs.writeFileSync(path.join(src, ".buydy-source-sha"), `${sha}\n`);
  fs.writeFileSync(path.join(src, "package.json"), '{"workspaces":["packages/a"]}\n');
  fs.mkdirSync(path.join(src, "packages/a"), { recursive: true });
  fs.writeFileSync(path.join(src, "packages/a/package.json"), '{"name":"@buydy/a"}\n');
  fs.mkdirSync(path.join(src, "node_modules/dep"), { recursive: true });
  fs.writeFileSync(path.join(src, ".env"), "SECRET=1\n");
  linkWorkspaces(src);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-tar-"));
  const packed = packRelease({ root: src, outDir: out, key: "test-key" });
  return { archive: packed.file, sha256: packed.sha256 };
}

function manifestFor(sha, packed) {
  return {
    sha,
    assets: { "test-key": { url: `https://example.test/${sha}.tar.gz`, sha256: packed.sha256 } },
  };
}

const serve = (packed) => async () => ({
  ok: true,
  arrayBuffer: async () => fs.readFileSync(packed.archive),
});

test("stageRelease downloads this system's file, checks it, and swap/rollback/prune keep data alone", async () => {
  const env = tempEnv();
  const data = path.join(env.BUYDY_AGENT_INSTALL, "data");
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, ".env"), "KEEP=1\n");
  const oldPack = buildRelease("oldsha");
  const newPack = buildRelease("newsha");
  const oldDir = await stageRelease({
    env,
    manifest: manifestFor("oldsha", oldPack),
    platformKey: "test-key",
    fetchImpl: serve(oldPack),
  });
  const newDir = await stageRelease({
    env,
    manifest: manifestFor("newsha", newPack),
    platformKey: "test-key",
    fetchImpl: serve(newPack),
  });
  swapCurrent(oldDir, env);
  swapCurrent(newDir, env);
  assert.equal(fs.realpathSync(customerCurrentPath(env)), fs.realpathSync(newDir));
  rollbackCurrent(oldDir, env);
  assert.equal(fs.realpathSync(customerCurrentPath(env)), fs.realpathSync(oldDir));
  pruneReleases(["oldsha"], env);
  assert.equal(fs.existsSync(newDir), false);
  assert.equal(fs.readFileSync(path.join(data, ".env"), "utf8"), "KEEP=1\n");
});

test("a file that does not match its checksum is refused and nothing is staged", async () => {
  const env = tempEnv();
  const packed = buildRelease("badsha");
  const manifest = manifestFor("badsha", { ...packed, sha256: "0".repeat(64) });
  await assert.rejects(
    stageRelease({ env, manifest, platformKey: "test-key", fetchImpl: serve(packed) }),
    /does not match its checksum/
  );
  assert.equal(fs.existsSync(path.join(customerReleaseDir("badsha", env), "package.json")), false);
});

test("a system the release was not built for is named", () => {
  assert.throws(
    () =>
      releaseAssetFor(
        { assets: { "darwin-arm64": { url: "u", sha256: "a".repeat(64) } } },
        "linux-x64"
      ),
    /no build for linux-x64 \(built for: darwin-arm64\)/
  );
  assert.equal(releaseAssetName("win32-x64"), "buydy-agent-win32-x64.tar.gz");
});

test("a staged release has its workspace links and no secrets", async () => {
  const env = tempEnv();
  const packed = buildRelease("linksha");
  const dest = await stageRelease({
    env,
    manifest: manifestFor("linksha", packed),
    platformKey: "test-key",
    fetchImpl: serve(packed),
  });
  assert.equal(fs.existsSync(path.join(dest, ".env")), false);
  assert.equal(fs.existsSync(path.join(dest, "node_modules/dep")), true);
  const link = path.join(dest, "node_modules/@buydy/a/package.json");
  assert.equal(JSON.parse(fs.readFileSync(link, "utf8")).name, "@buydy/a");
});
