import fs from "node:fs";
import path from "node:path";
import { normalizeOpenMarketBuyDayState, agentTraderLogDir } from "@buydy/se-agent";

const FILE_NAME = "open-market-buys-day.json";

const dayDir = agentTraderLogDir;

function dayPath(dir) {
  return path.join(dir || dayDir(), FILE_NAME);
}

/**
 * @param {string} [dir]
 * @param {Date} [now]
 */
export function readOpenMarketBuyDayState(dir, now = new Date()) {
  try {
    const raw = fs.readFileSync(dayPath(dir), "utf8");
    return normalizeOpenMarketBuyDayState(JSON.parse(raw), now);
  } catch {
    return normalizeOpenMarketBuyDayState(null, now);
  }
}

/**
 * @param {{ day: string, buys: Array<object> }} state
 * @param {string} [dir]
 */
export function writeOpenMarketBuyDayState(state, dir) {
  const normalized = normalizeOpenMarketBuyDayState(state, new Date());
  const targetDir = dir || dayDir();
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(dayPath(targetDir), `${JSON.stringify(normalized, null, 2)}\n`, "utf8");
  return normalized;
}
