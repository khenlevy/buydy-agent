/**
 * First start installs what the client machine is missing: Node 24, Ollama with qwen3.5:9b,
 * and the IBKR gateway. A later start reuses what is already up. IBKR login stays manual.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureIbkrGatewayProcessRunning } from "@buydy/se-ibkr";
import { ensureOllamaReady } from "@buydy/se-ollama";
import { customerDataHome, customerInstallHome } from "@buydy/se-agent-profile";
import { ensureOllamaInstalled } from "./deploy/releaseLocalMac/ollamaBinary.js";

const NODE_VERSION = "24.11.1";

function nodeArchive() {
  const platform = process.platform === "win32" ? "win" : process.platform;
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  const ext = platform === "win" ? "zip" : "tar.gz";
  const folder = `node-v${NODE_VERSION}-${platform === "win" ? "win" : platform}-${arch}`;
  return {
    folder,
    url: `https://nodejs.org/dist/v${NODE_VERSION}/${folder}.${ext}`,
    bin: platform === "win" ? path.join(folder, "node.exe") : path.join(folder, "bin", "node"),
  };
}

/** Re-run this start under Node 24 when the current Node is older. */
export function ensureCustomerNode(options = {}) {
  const major = Number(String(process.versions.node).split(".")[0]);
  if (major >= 24 || process.env.BUYDY_AGENT_NODE_REEXEC === "1") return { reexec: false };
  const installHome = options.installHome || customerInstallHome();
  const archive = nodeArchive();
  const nodeBin = path.join(installHome, "node", archive.bin);
  if (!fs.existsSync(nodeBin)) {
    fs.mkdirSync(path.join(installHome, "node"), { recursive: true });
    const download = path.join(installHome, "node", path.basename(archive.url));
    const curl = spawnSync("curl", ["-fL", "-o", download, archive.url], { stdio: "inherit" });
    if (curl.status !== 0) {
      throw new Error(
        "Could not download Node.js 24. Check the internet connection and run yarn start again."
      );
    }
    if (download.endsWith(".zip")) {
      spawnSync("unzip", ["-q", "-o", download, "-d", path.join(installHome, "node")], {
        stdio: "inherit",
      });
    } else {
      spawnSync("tar", ["-xzf", download, "-C", path.join(installHome, "node")], {
        stdio: "inherit",
      });
    }
  }
  if (!fs.existsSync(nodeBin)) {
    throw new Error(
      "Node.js 24 was downloaded but the node binary is missing. Run yarn start again."
    );
  }
  const run = spawnSync(nodeBin, process.argv.slice(1), {
    stdio: "inherit",
    env: { ...process.env, BUYDY_AGENT_NODE_REEXEC: "1" },
  });
  process.exit(run.status ?? 1);
}

/**
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{ ensureOllama?: Function, ensureGateway?: Function }} [options]
 */
export async function ensureCustomerRuntime(env = process.env, options = {}) {
  const dataHome = options.dataHome || customerDataHome(env);
  const installHome = options.installHome || customerInstallHome(env);
  fs.mkdirSync(path.join(dataHome, "logs"), { recursive: true });

  const ollamaBin = (options.ensureOllamaInstalled || ensureOllamaInstalled)();
  await (options.ensureOllamaReady || ensureOllamaReady)({
    baseUrl: env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
    model: "qwen3.5:9b",
  });
  void ollamaBin;

  const gateway = await (options.ensureGateway || ensureIbkrGatewayProcessRunning)({
    gatewayUrl: env.IBKR_GATEWAY_URL || "https://127.0.0.1:5055",
    installDir: path.join(installHome, ".ibkr-gateway"),
    logDir: path.join(dataHome, "logs"),
  });
  if (gateway?.running === false) {
    throw new Error(
      gateway.reason === "gateway_port_not_managed"
        ? `Nothing listens on IBKR_GATEWAY_URL (${gateway.gatewayUrl}). Start that gateway, or remove the setting to use the built-in one on port 5055.`
        : "The IBKR gateway did not start on https://127.0.0.1:5055. Run yarn start again."
    );
  }
  return { ollama: true, gateway: true };
}

export function customerRuntimeHomeHint() {
  return path.join(os.homedir(), ".buydy-agent");
}
