import { execFileSync } from "node:child_process";
import fs from "node:fs";
import logger from "@buydy/se-logger";
import { sshFailureReason, sshStderrLine } from "./sshFailureReason.js";
import { localMacAgentEnvForwardKeys } from "../../deployConfig.js";
import { applyProfileOwnerScope, resolveLaunchProfile } from "./agentLaunchProfile.js";
import {
  AGENT_TUNNEL_FORWARDS,
  agentEnvFilePath,
  agentHome,
  agentTradingSettings,
  assertLoopbackEndpoints,
  buildAgentSshArgs,
  resolveAgentDeployMode,
  selectAgentMongoCredentials,
  selectAgentSshIdentity,
} from "@buydy/se-agent-profile";

function isDockerRuntime() {
  try {
    return fs.existsSync("/.dockerenv");
  } catch {
    return false;
  }
}

export function parseSimpleDotEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const content = fs.readFileSync(filePath, "utf8");
  const out = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

/**
 * Hydrates `DO_DROPLET_HOST` and `MONGO_*` from `.env.production` into `env`
 * when not already present, so local Mac runs can open the SSH tunnel and authenticate to Mongo.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function hydrateDropletTunnelEnv(env = process.env) {
  const prodEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.production"));
  const devEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.dev"));

  const keysToHydrate = [
    "DO_DROPLET_HOST",
    "MONGO_USERNAME",
    "MONGO_PASSWORD",
    "MONGO_DATABASE",
    "MONGO_URL",
  ];

  for (const key of keysToHydrate) {
    if (!env[key] && (prodEnv[key] || devEnv[key])) {
      env[key] = prodEnv[key] || devEnv[key];
    }
  }

  // A scoped agent Mongo user (AGENT_MONGO_*) replaces the shared one for this process only.
  const mongoCredential = selectAgentMongoCredentials({ ...devEnv, ...prodEnv, ...env });
  if (mongoCredential.scoped) {
    env.MONGO_USERNAME = mongoCredential.username;
    env.MONGO_PASSWORD = mongoCredential.password;
  }

  return {
    mongoCredentialScoped: mongoCredential.scoped,
    sshIdentity: selectAgentSshIdentity({ ...devEnv, ...prodEnv, ...env }),
    sshHost: env.DO_DROPLET_HOST || env.SSH_HOST || "",
    mongoPort: Number(env.TUNNEL_MONGO_PORT || env.MONGO_PORT) || 27017,
    apiPort: Number(env.TUNNEL_API_PORT) || 3001,
  };
}

/**
 * Fills agent + IBKR settings from one repo-root env file.
 *
 * With an agent profile (`AGENT_PROFILE` = sim | paper | live, see @buydy/se-agent-profile) the
 * profile names the file: dev profiles read `.env.dev` only and never inherit an agent key from
 * `.env.production`; live reads `.env.production` only. The profile's derived values (storage
 * dir, owner scope, broker mode, trace port) are then written over env.
 *
 * Without a profile (the live agent before its storage split): the pre-profile behaviour,
 * logged once as `agentProfileLegacyMode`.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
function isCustomerDeploy(env) {
  return (
    String(env.AGENT_DEPLOY_MODE || "")
      .trim()
      .toLowerCase() === "customer"
  );
}

export function hydrateAgentConfigEnv(env = process.env) {
  if (isCustomerDeploy(env)) {
    const fileEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
    const pinnedKeys = new Set([
      ...localMacAgentEnvForwardKeys,
      "AGENT_BROKER_MODE",
      "AGENT_ALLOW_ORDER_PLACEMENT",
      "AGENT_SCHEDULE_INTERVAL_MINUTES",
      "STOCKS_API_URL",
      "MONGO_URL",
      "MONGO_HOST",
    ]);
    pinnedKeys.delete("AGENT_PROFILE");
    pinnedKeys.delete("AGENT_DEPLOY_MODE");
    for (const key of pinnedKeys) {
      if (!env[key] && fileEnv[key]) env[key] = fileEnv[key];
    }
    const launch = resolveLaunchProfile(env, agentHome(env));
    for (const [key, value] of Object.entries(agentTradingSettings(launch.profile))) {
      env[key] = value;
    }
    if (launch.profile) Object.assign(env, launch.runtimeEnv);
    applyProfileOwnerScope(launch);
    return env;
  }
  const prodEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.production"));
  const devEnv = parseSimpleDotEnvFile(agentEnvFilePath(".env.dev"));
  const launch = resolveLaunchProfile(env, agentHome());
  let merged;
  let winningFile;
  if (launch.profile) {
    winningFile = launch.profile.envFile === ".env.production" ? prodEnv : devEnv;
    merged = winningFile;
  } else {
    const profile = String(env.AGENT_ENV_PROFILE || env.NODE_ENV || "development")
      .trim()
      .toLowerCase();
    const useDevOverlay = profile === "development" || profile === "dev";
    merged = useDevOverlay ? { ...prodEnv, ...devEnv } : prodEnv;
    winningFile = useDevOverlay ? devEnv : prodEnv;
  }
  const pinnedKeys = new Set([
    ...localMacAgentEnvForwardKeys,
    "AGENT_BROKER_MODE",
    "AGENT_ALLOW_ORDER_PLACEMENT",
    "AGENT_SCHEDULE_INTERVAL_MINUTES",
  ]);
  // The profile comes from the launcher only, never from an env file.
  pinnedKeys.delete("AGENT_PROFILE");

  for (const key of pinnedKeys) {
    if (winningFile[key]) {
      env[key] = winningFile[key];
    } else if (!env[key] && merged[key]) {
      env[key] = merged[key];
    }
  }

  // Same trading config in dev and prod. The profile file does not change it.
  for (const [key, value] of Object.entries(agentTradingSettings(launch.profile))) {
    env[key] = value;
  }

  if (launch.profile) Object.assign(env, launch.runtimeEnv);
  applyProfileOwnerScope(launch);
  return env;
}

const BROKER_PROFILE_KEYS = Object.freeze(["AGENT_BROKER_MODE", "AGENT_ALLOW_ORDER_PLACEMENT"]);

/**
 * The profile file is the only source for broker mode and order placement, and with an agent
 * profile the whole env must agree with it (account kind, trading mode, broker mode). A start
 * that disagrees exits before it can turn orders off, stop the IBKR keepalive, or rewrite the
 * book as fake sales.
 *
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function assertBrokerProfilePinned(env = process.env) {
  const launch = resolveLaunchProfile(env, agentHome());
  if (isCustomerDeploy(env)) {
    const winningFile = parseSimpleDotEnvFile(agentEnvFilePath(".env", env));
    if (launch.profile) {
      launch.assertCoherent(env);
      if (launch.profile.accountKind !== "none") {
        launch.assertCoherent({ ...winningFile, AGENT_PROFILE: launch.profile.name });
      }
    }
    return env;
  }
  const useDevOverlay = launch.profile
    ? launch.profile.envFile === ".env.dev"
    : ["development", "dev"].includes(
        String(env.AGENT_ENV_PROFILE || env.NODE_ENV || "development")
          .trim()
          .toLowerCase()
      );
  const winningFile = parseSimpleDotEnvFile(
    agentEnvFilePath(useDevOverlay ? ".env.dev" : ".env.production")
  );
  if (launch.profile) {
    launch.assertCoherent(env);
    // An IBKR profile's file must itself agree (an ibkr-live file under the paper profile
    // refuses instead of being silently rewritten). sim uses no broker keys from the file.
    if (launch.profile.accountKind !== "none") {
      launch.assertCoherent({ ...winningFile, AGENT_PROFILE: launch.profile.name });
    }
  }
  const keysToMatch = launch.profile ? ["AGENT_ALLOW_ORDER_PLACEMENT"] : BROKER_PROFILE_KEYS;
  const drifted = keysToMatch.filter(
    (key) => winningFile[key] && String(env[key] ?? "") !== String(winningFile[key])
  );
  if (drifted.length) {
    const err = new Error(
      `Refusing to start: ${drifted.join(", ")} does not match the ${useDevOverlay ? "dev" : "production"} env file.`
    );
    err.code = "BROKER_PROFILE_DRIFT";
    throw err;
  }
  return env;
}

function isLocalPortListening(port) {
  try {
    const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
      timeout: 3000,
    });
    return out.split("\n").some((line) => line.trim() && !line.startsWith("COMMAND"));
  } catch {
    return false;
  }
}

function sleepBlockingMs(ms) {
  const buf = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(buf), 0, 0, ms);
}

function stopLocalSshListeners(ports) {
  for (const port of ports) {
    try {
      const out = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], {
        encoding: "utf8",
        timeout: 3000,
      });
      for (const raw of out.split("\n")) {
        const pid = Number(raw.trim());
        if (!Number.isInteger(pid) || pid <= 0) continue;
        try {
          const cmd = execFileSync("ps", ["-p", String(pid), "-o", "comm="], {
            encoding: "utf8",
            timeout: 2000,
          }).trim();
          if (cmd === "ssh" || cmd.endsWith("/ssh")) {
            process.kill(pid, "SIGTERM");
          }
        } catch {
          /* already exited */
        }
      }
    } catch {
      /* no listener on port */
    }
  }
}

function waitForPortsListening(ports, maxWaitMs = 5_000) {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (ports.every((port) => isLocalPortListening(port))) return true;
    sleepBlockingMs(150);
  }
  return ports.every((port) => isLocalPortListening(port));
}

/**
 * Ensures a hardened, one-way outbound SSH tunnel (`Mac 127.0.0.1 -> Droplet 127.0.0.1`)
 * is active for both:
 * - Port `27017` (`mongo` `markets_data`)
 * - Port `3001` (`app-stocks-api-app`)
 *
 * The ssh arguments, the scoped identity (AGENT_SSH_USER / AGENT_SSH_IDENTITY_FILE, AGENT_MONGO_*)
 * and the loopback-only endpoint rule come from `@buydy/se-agent-profile` agentAccessPolicy:
 * non-interactive, pinned host key, no agent/X11/TTY/remote forwarding, `-L 127.0.0.1:<p>:127.0.0.1:<p>`.
 *
 * @param {{ env?: NodeJS.ProcessEnv, forceRestart?: boolean }} [options]
 */
export function ensureAgentSshTunnel(options = {}) {
  const env = options.env || process.env;
  const mode = resolveAgentDeployMode(env);

  if (mode === "customer") {
    assertLoopbackEndpoints(env);
    return {
      enabled: false,
      reason: "customer_mode",
      apiBaseUrl: env.STOCKS_API_URL,
      mongoHost: env.MONGO_HOST || "127.0.0.1",
      mongoPort: Number(env.MONGO_PORT) || 27017,
    };
  }

  if (isDockerRuntime() || env.AGENT_SSH_TUNNEL_ENABLED === "false") {
    return {
      enabled: false,
      reason: isDockerRuntime() ? "docker_runtime" : "disabled_by_env",
      apiBaseUrl: env.STOCKS_API_URL || "http://127.0.0.1:3001",
      mongoHost: env.MONGO_HOST || "127.0.0.1",
      mongoPort: Number(env.MONGO_PORT) || 27017,
    };
  }

  const { sshHost, mongoPort, apiPort, sshIdentity, mongoCredentialScoped } =
    hydrateDropletTunnelEnv(env);
  if (options.forceRestart) {
    stopLocalSshListeners([mongoPort, apiPort]);
    sleepBlockingMs(250);
  }
  const mongoListeningBefore = isLocalPortListening(mongoPort);
  const apiListeningBefore = isLocalPortListening(apiPort);

  const missingForwardPairs = [];
  if (!mongoListeningBefore) {
    missingForwardPairs.push({
      localPort: mongoPort,
      remotePort: AGENT_TUNNEL_FORWARDS.mongo.remotePort,
    });
  }
  if (!apiListeningBefore) {
    missingForwardPairs.push({
      localPort: apiPort,
      remotePort: AGENT_TUNNEL_FORWARDS.api.remotePort,
    });
  }
  const expectedPorts = missingForwardPairs.map((f) => f.localPort);

  if (missingForwardPairs.length > 0 && sshHost) {
    logger.business("[agent-ssh-tunnel] opening hardened one-way SSH tunnel", {
      sshHost,
      forwards: missingForwardPairs.map(
        (f) => `127.0.0.1:${f.localPort}:127.0.0.1:${f.remotePort}`
      ),
      scopedSshIdentity: sshIdentity.scoped,
      scopedMongoUser: mongoCredentialScoped,
    });

    try {
      execFileSync(
        "ssh",
        buildAgentSshArgs({
          sshHost,
          forwards: missingForwardPairs,
          user: sshIdentity.user,
          identityFile: sshIdentity.identityFile,
        }),
        {
          // stderr is read so a failure says why (DNS, network, refused, host key, auth).
          stdio: ["ignore", "ignore", "pipe"],
          timeout: 15_000,
        }
      );
    } catch (error) {
      const reason = sshFailureReason(error);
      const stderr = sshStderrLine(error);
      logger.warn("[agent-ssh-tunnel] ssh tunnel did not open", {
        action: "agentSshTunnelOpenFailed",
        reason,
        sshHost,
        stderr,
        retry: "next tunnel check (the next cycle or tool call)",
      });
      const failure = new Error(
        `ssh tunnel to ${sshHost} did not open (${reason})${stderr ? `: ${stderr}` : ""}`
      );
      failure.code = "AGENT_SSH_TUNNEL_FAILED";
      failure.reason = reason;
      throw failure;
    }
    waitForPortsListening(expectedPorts, 5_000);
  }

  const mongoReady = isLocalPortListening(mongoPort);
  const apiReady = isLocalPortListening(apiPort);

  env.MONGO_HOST = "127.0.0.1";
  env.MONGO_PORT = String(mongoPort);
  if (!env.STOCKS_API_URL || env.STOCKS_API_URL === "https://app.buydy.co") {
    env.STOCKS_API_URL = `http://127.0.0.1:${apiPort}`;
  }
  // Fail closed: past this point every endpoint the agent calls is on this Mac.
  assertLoopbackEndpoints(env);

  return {
    enabled: true,
    sshHost: sshHost || null,
    mongoTunnel: {
      localAddress: `127.0.0.1:${mongoPort}`,
      remoteTarget: "127.0.0.1:27017",
      listening: mongoReady,
    },
    apiTunnel: {
      localAddress: `127.0.0.1:${apiPort}`,
      remoteTarget: "127.0.0.1:3001",
      listening: apiReady,
    },
    apiBaseUrl: env.STOCKS_API_URL,
  };
}
