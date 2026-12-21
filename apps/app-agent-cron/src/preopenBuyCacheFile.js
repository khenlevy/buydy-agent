import path from "node:path";
import { agentTraderLogDir, readJsonRecovered, writeJsonAtomic } from "@buydy/se-agent";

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
    const raw = readJsonRecovered(cachePath(dir));
    if (!raw) return { entries: [] };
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
  const entries = Array.isArray(cache?.entries) ? cache.entries : [];
  const body = {
    scannedAt: cache?.scannedAt || new Date().toISOString(),
    entries,
  };
  writeJsonAtomic(cachePath(dir), body);
  return body;
}
