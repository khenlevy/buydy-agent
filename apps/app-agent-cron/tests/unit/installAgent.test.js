import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { clientLoginPlist, registerLoginItem } from "../../src/install/loginItem.js";
import { installAgent } from "../../src/install/installAgent.js";

function home() {
  return { BUYDY_AGENT_INSTALL: fs.mkdtempSync(path.join(os.tmpdir(), "buydy-inst-")) };
}

/** A tiny prebuilt release tree with one workspace and its dependencies. */
function releaseTree(sha) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-rel-"));
  fs.writeFileSync(path.join(root, ".buydy-source-sha"), `${sha}\n`);
  fs.writeFileSync(path.join(root, "package.json"), '{"workspaces":["packages/a"]}\n');
  fs.writeFileSync(path.join(root, ".env.example"), "IBKR_ACCOUNT_ID=\n");
  fs.mkdirSync(path.join(root, "packages/a"), { recursive: true });
  fs.writeFileSync(path.join(root, "packages/a/package.json"), '{"name":"@buydy/a"}\n');
  fs.mkdirSync(path.join(root, "node_modules/dep"), { recursive: true });
  return root;
}

test("the login item restarts the launcher after a crash but not after Quit", () => {
  const xml = clientLoginPlist({ nodePath: "/opt/node", env: home() });
  assert.match(xml, /<key>SuccessfulExit<\/key>\s*<false\/>/);
  assert.match(xml, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(xml, /launcher\.mjs/);
});

test("Windows registers a logon task and runs it now", () => {
  const calls = [];
  const spawn = (cmd, args) => (calls.push([cmd, ...args]), { status: 0 });
  registerLoginItem({ env: home(), platform: "win32", nodePath: "node.exe", spawn });
  assert.deepEqual(
    calls.map((c) => c.slice(0, 2)),
    [
      ["schtasks", "/Create"],
      ["schtasks", "/Run"],
    ]
  );
  assert.ok(calls[0].includes("/XML"));
});

test("the Windows task restarts after a failed exit and runs the current launcher", async () => {
  const { clientLogonTaskXml } = await import("../../src/install/loginItem.js");
  const xml = clientLogonTaskXml({ nodePath: "C:\\node.exe", env: home() });
  assert.match(xml, /<RestartOnFailure>/);
  assert.match(xml, /<ExecutionTimeLimit>PT0S</);
  assert.match(xml, /current[\\/]apps[\\/]app-agent-cron[\\/]launcher\.mjs/);
});

test("install keeps dependencies, links workspaces, seeds .env once, and registers login", () => {
  const env = home();
  const steps = [];
  const result = installAgent({
    env,
    releaseRoot: releaseTree("sha1"),
    pull: () => steps.push("pull"),
    register: () => (steps.push("login"), { kind: "test" }),
  });
  assert.deepEqual(steps, ["pull", "login"]);
  for (const dir of [result.launcher, result.release]) {
    assert.ok(fs.existsSync(path.join(dir, "node_modules/dep")));
    assert.ok(fs.existsSync(path.join(dir, "node_modules/@buydy/a/package.json")));
  }
  const envFile = path.join(result.data, ".env");
  fs.writeFileSync(envFile, "IBKR_ACCOUNT_ID=U1234567\n");
  installAgent({ env, releaseRoot: releaseTree("sha2"), pull() {}, register: () => ({}) });
  assert.equal(fs.readFileSync(envFile, "utf8"), "IBKR_ACCOUNT_ID=U1234567\n");
});
