import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "@buydy/se-agent";

const FILE_NAME = "preopen-buy-cache.json";

const cacheDir = agentTraderLogDir;

function cachePath(dir) {
  return path.join(dir || cacheDir(), FILE_NAME);
}

/**
 * @param {string} [dir]
 */
export function readPreopenCache(dir) {
  try {
    const raw = JSON.parse(fs.readFileSync(cachePath(dir), "utf8"));
    const entries = Array.isArray(raw?.entries) ? raw.entries : [];
    return { entries };
  } catch {
    return { entries: [] };
  }
}

/**
 * @param {{ entries: Array<object> }} cache
 * @param {string} [dir]
 */
export function writePreopenCache(cache, dir) {
  const targetDir = dir || cacheDir();
  fs.mkdirSync(targetDir, { recursive: true });
  const entries = Array.isArray(cache?.entries) ? cache.entries : [];
  const body = {
    scannedAt: cache?.scannedAt || new Date().toISOString(),
    entries,
  };
  fs.writeFileSync(cachePath(targetDir), `${JSON.stringify(body, null, 2)}\n`, "utf8");
  return body;
}
