import assert from "node:assert/strict";
import { test } from "node:test";
import { installDependencies, yarnCommand } from "../../src/customerBootstrap.js";

test("the Yarn that ran yarn start installs the release", () => {
  const yarn = yarnCommand({ npm_execpath: "/x/corepack/yarn-4.9.2.cjs" });
  assert.equal(yarn.command, process.execPath);
  assert.deepEqual(yarn.args, ["/x/corepack/yarn-4.9.2.cjs"]);
  assert.deepEqual(yarnCommand({}), { command: "yarn", args: [] });
});

test("a missing Yarn says to run corepack enable", () => {
  const spawn = () => ({ error: Object.assign(new Error("spawn yarn ENOENT"), { code: "ENOENT" }) });
  assert.throws(() => installDependencies("/tmp/x", {}, spawn), /corepack enable/);
});

test("a failed install names the folder and the next step", () => {
  const spawn = () => ({ status: 1, stderr: "YN0001: network down" });
  assert.throws(() => installDependencies("/tmp/x", {}, spawn), /\/tmp\/x failed.*network down/);
});
