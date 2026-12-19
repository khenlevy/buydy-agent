import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";
import { sleepMs } from "../shared/sleepMs.js";
import {
  IBKR_CLIENT_PORTAL_ZIP_URL,
  IBKR_DEFAULT_GATEWAY_PORT,
  IBKR_GATEWAY_KEYSTORE_PASSWORD,
  MACOS_ARM64_JRE_TAR_URL,
  buildLockedIbkrGatewayConfYaml,
} from "./gatewayConfig.js";
import { checkIbkrGatewayStatus } from "./gatewayStatus.js";
import { checkJavaRuntime } from "./javaRuntime.js";
import { patchVertxLoopbackBindClasses } from "./vertxLoopbackPatch.js";

const START_WAIT_MS = 10_000;
const START_POLL_MS = 600;

function downloadAndUnzipGateway(installDir, zipPath) {
  logger.business("[ibkr:setup] downloading official IBKR Client Portal Gateway", {
    url: IBKR_CLIENT_PORTAL_ZIP_URL,
    installDir,
  });
  execFileSync("curl", ["-fL", "-o", zipPath, IBKR_CLIENT_PORTAL_ZIP_URL], {
    stdio: "inherit",
  });
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", installDir], {
    stdio: "inherit",
  });
}

function downloadPortableJre(installDir) {
  const jreDir = path.join(installDir, "jre");
  fs.mkdirSync(jreDir, { recursive: true });
  const jreTarPath = path.join(installDir, "temurin-jre21.tar.gz");
  logger.business("[ibkr:setup] downloading portable Eclipse Temurin JRE 21", {
    url: MACOS_ARM64_JRE_TAR_URL,
    jreDir,
  });
  execFileSync("curl", ["-fL", "-o", jreTarPath, MACOS_ARM64_JRE_TAR_URL], {
    stdio: "inherit",
  });
  execFileSync("tar", ["-xzf", jreTarPath, "-C", jreDir], {
    stdio: "inherit",
  });
  if (fs.existsSync(jreTarPath)) {
    fs.unlinkSync(jreTarPath);
  }
}

/**
 * Downloads IBKR's official `clientportal.gw.zip` (and portable JRE 21 if Java is missing)
 * into `installDir` (`.ibkr-gateway`) and writes the locked-down `root/conf.yaml` allowing only `127.0.0.1`.
 *
 * @param {{ installDir: string }} options
 */
export function setupIbkrGatewayFiles(options) {
  const installDir = options.installDir;
  fs.mkdirSync(installDir, { recursive: true });
  const zipPath = path.join(installDir, "clientportal.gw.zip");
  const confPath = path.join(installDir, "root", "conf.yaml");
  const runSh = path.join(installDir, "bin", "run.sh");

  if (!fs.existsSync(runSh)) {
    downloadAndUnzipGateway(installDir, zipPath);
  }

  let javaCheck = checkJavaRuntime({ installDir });
  if (!javaCheck.ok && process.platform === "darwin") {
    downloadPortableJre(installDir);
    javaCheck = checkJavaRuntime({ installDir });
  }

  fs.mkdirSync(path.join(installDir, "root"), { recursive: true });
  fs.writeFileSync(confPath, buildLockedIbkrGatewayConfYaml(), "utf8");
  patchVertxLoopbackBindClasses(installDir);

  if (fs.existsSync(runSh)) {
    fs.chmodSync(runSh, 0o755);
  }

  return {
    installDir,
    confPath,
    runSh,
    java: javaCheck,
    lockedToLoopback: true,
  };
}

/**
 * Starts the local IBKR Client Portal Gateway in the background.
 *
 * @param {{ installDir: string, logDir: string }} options
 */
export async function startIbkrGatewayProcess(options) {
  const { installDir, logDir } = options;
  const setup = setupIbkrGatewayFiles({ installDir });
  const javaCheck = checkJavaRuntime({ installDir });
  if (!javaCheck.ok) {
    throw new Error(`Java runtime is required for IBKR Gateway. ${javaCheck.hint}`);
  }

  fs.mkdirSync(logDir, { recursive: true });

  const outFd = fs.openSync(path.join(logDir, "ibkr-gateway.stdout.log"), "a");
  const errFd = fs.openSync(path.join(logDir, "ibkr-gateway.stderr.log"), "a");

  const child = spawn("sh", ["bin/run.sh", "root/conf.yaml"], {
    cwd: installDir,
    detached: true,
    stdio: ["ignore", outFd, errFd],
    env: {
      ...process.env,
      PATH: `${path.dirname(javaCheck.javaBin)}:${process.env.PATH || ""}`,
    },
  });
  child.unref();

  const started = Date.now();
  while (Date.now() - started < START_WAIT_MS) {
    const status = await checkIbkrGatewayStatus({ installDir });
    if (status.running) return { ...status, setup };
    await sleepMs(START_POLL_MS);
  }

  return { ...(await checkIbkrGatewayStatus({ installDir })), setup };
}

/**
 * Ensures the Client Portal Gateway JVM is listening on loopback; starts it when absent.
 *
 * @param {{ gatewayUrl?: string, installDir?: string, logDir?: string }} [options]
 */
export async function ensureIbkrGatewayProcessRunning(options = {}) {
  const status = await checkIbkrGatewayStatus(options);
  if (status.running) {
    return { ...status, started: false };
  }
  const installDir = options.installDir;
  const logDir = options.logDir;
  if (!installDir || !logDir) {
    return {
      ...status,
      started: false,
      reason: "gateway_not_running",
      hint: "Set installDir and logDir or run yarn ibkr:start",
    };
  }
  const started = await startIbkrGatewayProcess({ installDir, logDir });
  return { ...started, started: true };
}

/**
 * Stops any running local IBKR Client Portal Gateway process on `port` (default 5055).
 *
 * @param {{ port?: number }} [options]
 */
export function stopIbkrGatewayProcess(options = {}) {
  const port = Number(options.port) || IBKR_DEFAULT_GATEWAY_PORT;
  const killedPids = [];
  try {
    const out = execFileSync("lsof", ["-ti", `TCP:${port}`, "-sTCP:LISTEN"], {
      encoding: "utf8",
      timeout: 3000,
    });
    const pids = out
      .split("\n")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGTERM");
        killedPids.push(pid);
      } catch {
        // Process already exited between lsof and kill.
      }
    }
  } catch {
    // No listener on port
  }
  return { stopped: true, port, killedPids };
}

/**
 * Exports the gateway self-signed cert and installs it in the macOS login keychain as trusted.
 * Reduces Chrome `certificate_unknown` / failed TLS during SSO (user must approve macOS prompt).
 *
 * @param {{ installDir: string }} options
 */
export function trustIbkrGatewayCertOnMac(options) {
  if (process.platform !== "darwin") {
    return {
      ok: false,
      reason: "macos_only",
      hint: "Trust https://localhost:5055 manually in your browser.",
    };
  }
  const installDir = options.installDir;
  const keystore = path.join(installDir, "root", "vertx.jks");
  if (!fs.existsSync(keystore)) {
    return { ok: false, reason: "missing_keystore", keystore };
  }
  const javaCheck = checkJavaRuntime({ installDir });
  if (!javaCheck.ok) {
    return { ok: false, reason: "java_missing", java: javaCheck };
  }
  const certPath = path.join(installDir, "root", "localhost-gateway.crt");
  const keytoolBin = path.join(path.dirname(javaCheck.javaBin), "keytool");
  execFileSync(
    keytoolBin,
    [
      "-exportcert",
      "-alias",
      "localhost",
      "-file",
      certPath,
      "-keystore",
      keystore,
      "-storepass",
      IBKR_GATEWAY_KEYSTORE_PASSWORD,
    ],
    { stdio: "pipe" }
  );
  try {
    execFileSync(
      "security",
      [
        "add-trusted-cert",
        "-r trustRoot",
        "-k",
        `${process.env.HOME}/Library/Keychains/login.keychain-db`,
        certPath,
      ],
      { stdio: "inherit" }
    );
    return { ok: true, certPath };
  } catch (error) {
    return {
      ok: false,
      reason: "security_add_trusted_cert_failed",
      certPath,
      error: error?.message || String(error),
      hint: "Run manually: open Keychain Access → import localhost-gateway.crt → Always Trust.",
    };
  }
}
