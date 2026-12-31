import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";
import {
  classifyListeners,
  listenerPids,
  readListeningSockets,
} from "../shared/listeningSockets.js";
import { sleepMs } from "../shared/sleepMs.js";
import {
  IBKR_CLIENT_PORTAL_ZIP_URL,
  IBKR_DEFAULT_GATEWAY_PORT,
  IBKR_GATEWAY_KEYSTORE_PASSWORD,
  buildLockedIbkrGatewayConfYaml,
  portableJreDownload,
} from "./gatewayConfig.js";
import { checkIbkrGatewayStatus } from "./gatewayStatus.js";
import { checkJavaRuntime } from "./javaRuntime.js";
import { patchVertxLoopbackBindClasses } from "./vertxLoopbackPatch.js";
import { extractZip } from "./zipArchive.js";

/** The first start on a slow PC takes longer than on a Mac. */
const START_WAIT_MS = 30_000;
const START_POLL_MS = 600;

/** The last gateway this process launched, until it is replaced or exits. */
let launchedChild = null;

function downloadAndUnzipGateway(installDir, zipPath) {
  logger.business("[ibkr:setup] downloading official IBKR Client Portal Gateway", {
    url: IBKR_CLIENT_PORTAL_ZIP_URL,
    installDir,
  });
  execFileSync("curl", ["-fL", "-o", zipPath, IBKR_CLIENT_PORTAL_ZIP_URL], {
    stdio: "inherit",
  });
  extractZip(zipPath, installDir);
}

function downloadPortableJre(installDir, jre) {
  const jreDir = path.join(installDir, "jre");
  fs.mkdirSync(jreDir, { recursive: true });
  const archivePath = path.join(installDir, jre.file);
  logger.business("[ibkr:setup] downloading portable Eclipse Temurin JRE 21", {
    url: jre.url,
    jreDir,
  });
  execFileSync("curl", ["-fL", "-o", archivePath, jre.url], {
    stdio: "inherit",
  });
  if (jre.file.endsWith(".zip")) extractZip(archivePath, jreDir);
  else
    execFileSync("tar", ["-xzf", archivePath, "-C", jreDir], {
      stdio: "inherit",
    });
  fs.rmSync(archivePath, { force: true });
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
  const jre = portableJreDownload();
  if (!javaCheck.ok && jre) {
    downloadPortableJre(installDir, jre);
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

/** IBKR's own start script for this system. */
function gatewayCommand() {
  return process.platform === "win32"
    ? { cmd: "cmd.exe", args: ["/d", "/c", "bin\\run.bat", "root\\conf.yaml"] }
    : { cmd: "sh", args: ["bin/run.sh", "root/conf.yaml"] };
}

/** The environment with `javaBin`'s folder first on PATH. Windows spells the key `Path`. */
function envWithJava(javaBin) {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") || "PATH";
  const value = [path.dirname(javaBin), process.env[key]].filter(Boolean).join(path.delimiter);
  return { ...process.env, [key]: value };
}

/** A gateway reachable from the network is stopped at once: the agent is loopback only. */
function assertGatewayOnLoopback() {
  const port = IBKR_DEFAULT_GATEWAY_PORT;
  const { exposed } = classifyListeners(readListeningSockets(port), port);
  if (!exposed.length) return;
  stopIbkrGatewayProcess({ port });
  logger.error("[ibkr:gateway] stopped: the gateway was reachable from the network", {
    action: "gatewayStoppedNotLoopback",
    reason: "gateway_not_loopback",
    port,
  });
  const err = new Error("The IBKR gateway was not limited to this computer, so it was stopped.");
  err.code = "WILDCARD_PORT_EXPOSURE";
  throw err;
}

/**
 * Ends a gateway start script and its Java process. Without this, one that never got the port
 * keeps running, and each retry adds another.
 *
 * @param {{ pid?: number, exitCode: number|null, signalCode: string|null } | null} child
 * @returns {boolean} true when a running one was told to stop
 */
export function stopLaunchedGateway(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return false;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
    } else {
      // `detached` made the script the leader of its own process group, which Java shares.
      process.kill(-child.pid, "SIGTERM");
    }
  } catch (error) {
    logger.warn("[ibkr:gateway] could not stop the earlier gateway start", {
      action: "gatewayRetryCleanupFailed",
      reason: "process_stop_failed",
      pid: child.pid,
      error: error?.message || String(error),
    });
    return false;
  }
  logger.warn("[ibkr:gateway] stopped an earlier gateway start that never took the port", {
    action: "gatewayRetryCleanup",
    reason: "gateway_never_listened",
    pid: child.pid,
  });
  return true;
}

/**
 * Starts the local IBKR Client Portal Gateway in the background. Call it only when nothing listens
 * on the port: an earlier start by this process that is still not listening is stopped first.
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

  stopLaunchedGateway(launchedChild);
  const { cmd, args } = gatewayCommand();
  const child = spawn(cmd, args, {
    cwd: installDir,
    detached: true,
    stdio: ["ignore", outFd, errFd],
    env: envWithJava(javaCheck.javaBin),
    windowsHide: true,
  });
  child.unref();
  launchedChild = child;

  const started = Date.now();
  while (Date.now() - started < START_WAIT_MS) {
    const status = await checkIbkrGatewayStatus({ installDir });
    if (status.running) {
      assertGatewayOnLoopback();
      return { ...status, setup };
    }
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
  if (status.portCheckFailed) {
    // The port may be taken by a healthy gateway. The next tick checks again.
    return { ...status, started: false, reason: "socket_check_unavailable" };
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
  for (const pid of listenerPids(classifyListeners(readListeningSockets(port), port).listeners)) {
    try {
      process.kill(pid, "SIGTERM");
      killedPids.push(pid);
    } catch {
      // Process already exited between the read and the kill.
    }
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
