import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  agentHome,
  customerCurrentPath,
  customerDataHome,
  customerInstallHome,
  customerReleaseDir,
  customerReleasesDir,
} from "../../src/index.js";

test("customer install paths stay on the platform home and honor BUYDY_AGENT_INSTALL", () => {
  const mac = customerInstallHome({}, "darwin");
  assert.equal(mac, path.join(os.homedir(), ".buydy-agent"));
  const win = customerInstallHome(
    { LOCALAPPDATA: "/tmp/local-app-data" },
    "win32",
  );
  assert.equal(win, path.join("/tmp/local-app-data", "buydy-agent"));
  const custom = { BUYDY_AGENT_INSTALL: "/tmp/buydy-install" };
  assert.equal(
    customerInstallHome(custom, "darwin"),
    path.resolve("/tmp/buydy-install"),
  );
  assert.equal(
    customerDataHome(custom, "darwin"),
    path.join(path.resolve("/tmp/buydy-install"), "data"),
  );
  assert.equal(
    customerReleasesDir(custom, "darwin"),
    path.join(path.resolve("/tmp/buydy-install"), "releases"),
  );
  assert.equal(
    customerReleaseDir("abc123", custom, "darwin"),
    path.join(path.resolve("/tmp/buydy-install"), "releases", "abc123"),
  );
  assert.equal(
    customerCurrentPath(custom, "darwin"),
    path.join(path.resolve("/tmp/buydy-install"), "current"),
  );
});

test("BUYDY_AGENT_HOME still wins for agentHome and owner checkout stays the repo", () => {
  assert.equal(agentHome({ BUYDY_AGENT_HOME: "/opt/agent" }), "/opt/agent");
  assert.ok(agentHome({}).includes("Buydy") || agentHome({}).endsWith("Buydy"));
});
