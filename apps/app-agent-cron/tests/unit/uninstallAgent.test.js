import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { AGENT_MENU_ITEM, agentMenuItems } from "@buydy/se-agent";
import {
  parseAddedTools,
  readAddedTools,
  recordAddedTools,
} from "../../src/install/addedTools.js";
import { confirmUninstall } from "../../src/install/confirmUninstall.js";
import {
  removeToolCommands,
  uninstallAgent,
  windowsCleanupScript,
} from "../../src/install/uninstallAgent.js";

function home() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-un-"));
  return { BUYDY_AGENT_INSTALL: path.join(root, "agent") };
}

const menu = (uninstallable) =>
  agentMenuItems({
    control: {},
    profileName: "live",
    buydyToken: "valid",
    brokerLoggedIn: true,
    uninstallable,
  }).map((item) => item.id);

test("Uninstall is the last menu item, on a client install only", () => {
  assert.equal(menu(true).at(-1), AGENT_MENU_ITEM.uninstall);
  assert.equal(menu(false).includes(AGENT_MENU_ITEM.uninstall), false);
});

test("only the tools the installer added are recorded, across reruns", () => {
  const env = home();
  assert.equal(parseAddedTools("brew:node@24; rm -rf /"), null);
  assert.equal(parseAddedTools("apt:x"), null);
  recordAddedTools("brew:node@24 ollama", env);
  recordAddedTools("brew:", env);
  assert.deepEqual(readAddedTools(env), {
    manager: "brew",
    ids: ["node@24", "ollama"],
  });
});

test("tool removal stops the Ollama service before removing it", () => {
  assert.deepEqual(removeToolCommands({ manager: "brew", ids: ["ollama"] }), [
    ["brew", "services", "stop", "ollama"],
    ["brew", "uninstall", "--ignore-dependencies", "ollama"],
  ]);
  assert.deepEqual(removeToolCommands({ manager: null, ids: [] }), []);
});

test("macOS uninstall stops the gateway, removes model, tools, home and login item", () => {
  const env = home();
  fs.mkdirSync(path.join(env.BUYDY_AGENT_INSTALL, "data"), { recursive: true });
  recordAddedTools("brew:ollama", env);
  const ran = [];
  const order = [];
  const cwd = process.cwd();
  const result = uninstallAgent({
    env,
    platform: "darwin",
    spawn: (cmd, args) => (ran.push([cmd, ...args].join(" ")), { status: 0 }),
    stopGateway: () => order.push("gateway"),
    unregister: () => order.push("login"),
  });
  process.chdir(cwd);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(order, ["gateway", "login"]);
  assert.ok(ran.some((line) => line.startsWith("ollama rm ")));
  assert.ok(ran.includes("brew uninstall --ignore-dependencies ollama"));
  assert.equal(fs.existsSync(env.BUYDY_AGENT_INSTALL), false);
  assert.equal(fs.existsSync(`${env.BUYDY_AGENT_INSTALL}-tools.json`), false);
});

test("Windows hands the file removal to a cleanup that waits for this process", () => {
  const script = windowsCleanupScript({
    pid: 42,
    home: "C:\\Users\\a\\AppData\\Local\\buydy-agent",
    record: "C:\\x-tools.json",
    commands: [
      ["winget", "uninstall", "--id", "Ollama.Ollama", "-e", "--silent"],
    ],
  });
  const lines = script.split("\n");
  assert.match(lines[0], /Wait-Process -Id 42/);
  assert.ok(
    lines.findIndex((l) => l.includes("winget")) <
      lines.findIndex((l) => l.includes("Remove-Item")),
  );
  assert.match(lines.at(-1), /schtasks \/Delete/);
});

test("the dialog defaults to Cancel and only Uninstall confirms", () => {
  const reply =
    (stdout, status = 0) =>
    () => ({ status, stdout });
  assert.equal(
    confirmUninstall({
      platform: "darwin",
      spawn: reply("button returned:Uninstall"),
    }),
    true,
  );
  assert.equal(
    confirmUninstall({ platform: "darwin", spawn: reply("", 1) }),
    false,
  );
  assert.equal(
    confirmUninstall({ platform: "win32", spawn: reply("Cancel\n") }),
    false,
  );
  assert.equal(confirmUninstall({ platform: "linux" }), false);
});
