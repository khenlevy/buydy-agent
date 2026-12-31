import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_PROFILES } from "@buydy/se-agent-profile";
import {
  pauseLiveClient,
  readLiveClientStatus,
  startLiveClient,
  stopLiveClient,
} from "../../src/deploy/liveClient.js";
import { CLIENT_LOGIN_LABEL } from "../../src/install/loginItem.js";

const RUNNING = {
  exists: () => true,
  isLoaded: (label) => label === CLIENT_LOGIN_LABEL,
  isRunning: (label) => label === CLIENT_LOGIN_LABEL,
  probe: async () => ({ state: "free", pid: null }),
  sleep: async () => {},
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

function starter(overrides) {
  const calls = { registered: 0, resumed: 0 };
  const deps = {
    ...RUNNING,
    register: () => (calls.registered += 1),
    resume: () => (calls.resumed += 1),
    ...overrides,
  };
  return { calls, start: () => startLiveClient(deps) };
}

test("start leaves a healthy agent alone, however often it is called", async () => {
  const { calls, start } = starter();
  for (let i = 0; i < 3; i += 1) assert.equal((await start()).action, "already_running");
  assert.deepEqual(calls, { registered: 0, resumed: 0 });
});

test("start resumes a paused agent without restarting it", async () => {
  const { calls, start } = starter({
    readControl: () => ({ paused: true, status: "running" }),
  });
  const res = await start();
  assert.equal(res.action, "already_running");
  assert.equal(res.resumed, true);
  assert.deepEqual(calls, { registered: 0, resumed: 1 });
});

test("start brings back an agent that was quit but whose login item is still loaded", async () => {
  const { calls, start } = starter({ isRunning: () => false });
  assert.equal((await start()).action, "started");
  assert.equal(calls.registered, 1);
});

test("start restarts a broken agent, but never one that is updating", async () => {
  const dead = starter({ readControl: () => ({ paused: false, status: "error" }) });
  assert.equal((await dead.start()).action, "restarted");
  const noPage = { fetchFn: async () => Promise.reject(new Error("refused")) };
  const pageless = starter(noPage);
  assert.equal((await pageless.start()).action, "restarted");
  const updating = starter({ ...noPage, readUpdateStatus: () => ({ state: "updating" }) });
  assert.equal((await updating.start()).action, "already_running");
  assert.equal(updating.calls.registered, 0);
});

test("start sees a launcher that was started by hand", async () => {
  const { calls, start } = starter({
    isRunning: () => false,
    probe: async () => ({ state: "running", pid: 1 }),
  });
  assert.equal((await start()).action, "already_running");
  assert.equal(calls.registered, 0);
});

test("start refuses beside another IBKR trader", async () => {
  const paper = (label) => label === AGENT_PROFILES.paper.launchdLabel;
  const { calls, start } = starter({ isLoaded: paper });
  assert.equal((await start()).reason, "ibkr_gateway_in_use_by_other_profile");
  assert.equal(calls.registered, 0);
});

test("pause keeps the agent up", () => {
  let paused = 0;
  assert.equal(pauseLiveClient({ ...RUNNING, pause: () => (paused += 1) }).ok, true);
  assert.equal(paused, 1);
});

test("stop is ok only once nothing runs", async () => {
  let removed = 0;
  const unregister = () => (removed += 1);
  const gone = { ...RUNNING, unregister, isRunning: () => false };
  assert.equal((await stopLiveClient(gone)).ok, true);
  assert.equal(removed, 1);
  assert.equal((await stopLiveClient({ ...RUNNING, unregister })).reason, "client_still_running");
});
