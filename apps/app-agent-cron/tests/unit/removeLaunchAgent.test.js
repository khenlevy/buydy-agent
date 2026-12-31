import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { removeLaunchAgent } from "../../src/deploy/releaseLocalMac/launchctl.js";

test("a stopped job loses its login file, after it is unloaded", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plist-"));
  try {
    const plist = path.join(dir, "job.plist");
    fs.writeFileSync(plist, "x");
    const unloaded = [];
    const unload = (file) => unloaded.push(fs.existsSync(file));
    assert.equal(removeLaunchAgent(plist, unload), true);
    assert.deepEqual(unloaded, [true]);
    assert.equal(fs.existsSync(plist), false);
    assert.equal(removeLaunchAgent(plist, unload), false);
    assert.equal(unloaded.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
