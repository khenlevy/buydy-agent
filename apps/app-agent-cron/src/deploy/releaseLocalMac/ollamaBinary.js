// Finds the ollama binary, installing it via Homebrew or the official standalone archive when absent.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import logger from "@buydy/se-logger";
import { resolveOllamaBinaryPath } from "@buydy/se-ollama";

const OLLAMA_DARWIN_DOWNLOAD_URL =
  "https://github.com/ollama/ollama/releases/latest/download/ollama-darwin.tgz";

function resolveBrewPath() {
  return (
    ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].find((bin) => fs.existsSync(bin)) || null
  );
}

function installOllamaStandaloneBinary() {
  const targetDir = fs.existsSync("/opt/homebrew/bin")
    ? "/opt/homebrew/bin"
    : path.join(os.homedir(), ".local", "bin");
  fs.mkdirSync(targetDir, { recursive: true });
  const tmpTar = path.join(os.tmpdir(), `ollama-darwin-${Date.now()}.tgz`);
  const downloadUrl = OLLAMA_DARWIN_DOWNLOAD_URL;

  logger.business("[release:agent] downloading official Ollama macOS standalone binary", {
    downloadUrl,
    targetDir,
  });

  try {
    execFileSync("curl", ["-fL", "-o", tmpTar, downloadUrl], {
      stdio: "inherit",
    });
    execFileSync("tar", ["-xzf", tmpTar, "-C", targetDir], {
      stdio: "inherit",
    });
    const binPath = path.join(targetDir, "ollama");
    if (fs.existsSync(binPath)) {
      fs.chmodSync(binPath, 0o755);
      return binPath;
    }
    throw new Error(`Extracted archive did not produce ${binPath}`);
  } finally {
    if (fs.existsSync(tmpTar)) {
      fs.unlinkSync(tmpTar);
    }
  }
}

/** Homebrew install; the binary path on success, null when brew fails or leaves no binary. */
function tryBrewInstallOllama(brewPath) {
  try {
    logger.business("[release:agent] attempting ollama install via Homebrew");
    execFileSync(brewPath, ["install", "ollama"], { stdio: "inherit" });
    return resolveOllamaBinaryPath();
  } catch (brewErr) {
    logger.business(
      "[release:agent] Homebrew install unavailable (e.g. Xcode license), falling back to standalone binary",
      { error: brewErr?.message || String(brewErr) }
    );
    return null;
  }
}

/** Path of an installed ollama binary, installing it first when none is found. */
export function ensureOllamaInstalled() {
  const existing = resolveOllamaBinaryPath();
  if (existing) return existing;
  // The builds below are for macOS. On Windows the installer puts Ollama in place.
  if (process.platform !== "darwin") {
    throw new Error("Ollama is not installed. Run the Buydy agent installer again.");
  }

  const brewPath = resolveBrewPath();
  const installed = brewPath ? tryBrewInstallOllama(brewPath) : null;
  return installed || installOllamaStandaloneBinary();
}
