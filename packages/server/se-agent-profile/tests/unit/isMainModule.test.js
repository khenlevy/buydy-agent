import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";
import { isMainModule } from "../../src/isMainModule.js";

const helper = pathToFileURL(path.resolve("src/isMainModule.js")).href;

function scriptBehindLink() {
  const real = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-main-"));
  const script = path.join(real, "entry.mjs");
  fs.writeFileSync(
    script,
    `import { isMainModule } from ${JSON.stringify(helper)};\nprocess.stdout.write(String(isMainModule(import.meta.url)));\n`
  );
  const link = `${real}-link`;
  fs.symlinkSync(real, link, "dir");
  return { real: script, linked: path.join(link, "entry.mjs") };
}

test("a script started through a symlinked folder still knows it is the main module", () => {
  const { real, linked } = scriptBehindLink();
  for (const file of [real, linked]) {
    const res = spawnSync(process.execPath, [file], { encoding: "utf8" });
    assert.equal(res.stdout, "true", file);
  }
});

test("an imported module, a missing path and no path are not the main module", () => {
  const { real } = scriptBehindLink();
  assert.equal(isMainModule(pathToFileURL(real).href, path.join(os.tmpdir(), "nope.mjs")), false);
  assert.equal(isMainModule(pathToFileURL(real).href, ""), false);
  assert.equal(isMainModule(import.meta.url, real), false);
});
