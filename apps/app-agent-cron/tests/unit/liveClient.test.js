import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_PROFILES } from "@buydy/se-agent-profile";
import {
  readLiveClientStatus,
  startLiveClient,
  stopLiveClient,
} from "../../src/deploy/liveClient.js";
import { CLIENT_LOGIN_LABEL } from "../../src/install/loginItem.js";

const RUNNING = {
  exists: () => true,
  isLoaded: (label) => label === CLIENT_LOGIN_LABEL,
  readControl: () => ({ paused: false, status: "running" }),
  readUpdateStatus: () => ({ state: "idle" }),
  checkForUpdate: async () => ({
    currentSha: "a",
    manifest: { sha: "a" },
    updateAvailable: false,
  }),
  fetchFn: async () => new Response(JSON.stringify({ ibkrLoggedIn: true })),
};

test("the live client is ok only when it runs the published release alone", async () => {
  assert.equal((await readLiveClientStatus(RUNNING)).ok, true);
  const behind = { ...RUNNING, checkForUpdate: async () => ({ updateAvailable: true }) };
  assert.equal((await readLiveClientStatus(behind)).ok, false);
  const doubled = { ...RUNNING, isLoaded: () => true };
  const report = await readLiveClientStatus(doubled);
  assert.equal(report.ok, false);
  assert.ok(report.otherTraders.includes(AGENT_PROFILES.live.launchdLabel));
  const missing = await readLiveClientStatus({ ...RUNNING, exists: () => false });
  assert.equal(missing.reason, "client_not_installed");
});

test("start refuses beside another IBKR trader; stop removes the login item", () => {
  let registered = 0;
  const register = () => (registered += 1);
  const paper = (label) => label === AGENT_PROFILES.paper.launchdLabel;
  assert.equal(startLiveClient({ ...RUNNING, isLoaded: paper, register }).ok, false);
  assert.equal(registered, 0);
  assert.equal(startLiveClient({ ...RUNNING, isLoaded: () => false, register }).ok, true);
  assert.equal(registered, 1);
  let removed = 0;
  assert.equal(stopLiveClient({ unregister: () => (removed += 1) }).ok, true);
  assert.equal(removed, 1);
});
