import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENT_OWNED_COLLECTIONS,
  AGENT_READ_ONLY_COLLECTIONS,
  assertLoopbackEndpoints,
  buildAgentSshArgs,
  resolveAgentDeployMode,
  selectAgentMongoCredentials,
  selectAgentSshIdentity,
} from "../../src/index.js";

const owner = { AGENT_DEPLOY_MODE: "owner" };

test("every agent endpoint must be loopback", () => {
  assert.equal(assertLoopbackEndpoints(owner), true);
  assert.equal(
    assertLoopbackEndpoints({
      ...owner,
      STOCKS_API_URL: "http://localhost:3001",
      MONGO_HOST: "127.0.0.1",
    }),
    true
  );
  assert.throws(
    () =>
      assertLoopbackEndpoints({
        ...owner,
        STOCKS_API_URL: "https://app.buydy.co",
        MONGO_HOST: "mongo",
      }),
    (err) =>
      err.reason === "endpoint_not_loopback" &&
      err.details.remote.map((r) => r.name).join(",") === "stocksApi,mongo"
  );
  assert.throws(() =>
    assertLoopbackEndpoints({ ...owner, IBKR_GATEWAY_URL: "https://10.0.0.5:5055" })
  );
});

test("deploy mode is explicit", () => {
  assert.throws(() => resolveAgentDeployMode({}), (err) => err.reason === "agent_deploy_mode_missing");
  assert.throws(
    () => assertLoopbackEndpoints({}),
    (err) => err.reason === "agent_deploy_mode_missing"
  );
  assert.equal(resolveAgentDeployMode(owner), "owner");
});

test("customer mode allows HTTPS API and refuses remote Ollama, IBKR, Mongo, and a droplet host", () => {
  const customer = {
    AGENT_DEPLOY_MODE: "customer",
    STOCKS_API_URL: "https://api.example.com",
    MONGO_HOST: "127.0.0.1",
    OLLAMA_BASE_URL: "http://127.0.0.1:11434",
    IBKR_GATEWAY_URL: "https://127.0.0.1:5055",
  };
  assert.equal(assertLoopbackEndpoints(customer), true);
  assert.equal(
    assertLoopbackEndpoints({ ...customer, STOCKS_API_URL: "http://127.0.0.1:3001" }),
    true
  );
  assert.throws(
    () => assertLoopbackEndpoints({ ...customer, STOCKS_API_URL: "http://api.example.com" }),
    (err) => err.reason === "customer_api_refused"
  );
  assert.throws(
    () => assertLoopbackEndpoints({ ...customer, STOCKS_API_URL: "https://10.1.1.1" }),
    (err) => err.reason === "customer_api_refused"
  );
  assert.throws(
    () => assertLoopbackEndpoints({ ...customer, OLLAMA_BASE_URL: "http://192.168.1.9:11434" }),
    (err) => err.reason === "endpoint_not_loopback"
  );
  assert.throws(
    () => assertLoopbackEndpoints({ ...customer, IBKR_GATEWAY_URL: "https://10.0.0.8:5055" }),
    (err) => err.reason === "endpoint_not_loopback"
  );
  assert.throws(
    () => assertLoopbackEndpoints({ ...customer, MONGO_URL: "mongodb://db.example.com:27017/buydy_agent" }),
    (err) => err.reason === "endpoint_not_loopback" || err.reason === "customer_api_refused"
  );
  assert.throws(
    () => resolveAgentDeployMode({ ...customer, DO_DROPLET_HOST: "root@example" }),
    (err) => err.reason === "customer_droplet_host_refused"
  );
});

test("the tunnel is non-interactive, host-pinned, loopback-only and forwards nothing back", () => {
  const args = buildAgentSshArgs({
    sshHost: "droplet",
    forwards: [{ localPort: 27017, remotePort: 27017 }],
  });
  const opts = args.filter((_, i) => args[i - 1] === "-o");
  for (const o of [
    "BatchMode=yes",
    "StrictHostKeyChecking=yes",
    "ForwardAgent=no",
    "ForwardX11=no",
    "RequestTTY=no",
    "GatewayPorts=no",
    "ExitOnForwardFailure=yes",
  ]) {
    assert.ok(opts.includes(o), o);
  }
  assert.ok(args.includes("127.0.0.1:27017:127.0.0.1:27017"));
  assert.ok(!args.includes("-R") && !args.includes("-D"));
  assert.equal(args.at(-1), "droplet");
  assert.ok(!args.includes("-i") && !args.includes("-l"), "no scoped identity by default");
  const scoped = buildAgentSshArgs({ sshHost: "d", forwards: [], user: "buydy-agent", identityFile: "/k" });
  assert.deepEqual(scoped.slice(scoped.indexOf("-i"), scoped.indexOf("-i") + 4), ["-i", "/k", "-l", "buydy-agent"]);
});

test("scoped credentials win only when complete", () => {
  const shared = { MONGO_USERNAME: "admin", MONGO_PASSWORD: "p" };
  assert.deepEqual(selectAgentMongoCredentials(shared), { username: "admin", password: "p", scoped: false });
  assert.equal(selectAgentMongoCredentials({ ...shared, AGENT_MONGO_USERNAME: "agent" }).scoped, false);
  assert.deepEqual(
    selectAgentMongoCredentials({ ...shared, AGENT_MONGO_USERNAME: "agent", AGENT_MONGO_PASSWORD: "q" }),
    { username: "agent", password: "q", scoped: true }
  );
  assert.equal(selectAgentSshIdentity({ AGENT_SSH_USER: "a" }).scoped, false);
  assert.equal(selectAgentSshIdentity({ AGENT_SSH_USER: "a", AGENT_SSH_IDENTITY_FILE: "/k" }).scoped, true);
});

test("the agent owns only agent_* collections and never writes market data", () => {
  assert.ok(AGENT_OWNED_COLLECTIONS.every((c) => c.startsWith("agent_")));
  assert.ok(AGENT_READ_ONLY_COLLECTIONS.every((c) => !c.startsWith("agent_")));
});
