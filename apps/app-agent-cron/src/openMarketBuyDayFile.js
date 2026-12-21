import path from "node:path";
import {
  normalizeOpenMarketBuyDayState,
  agentTraderLogDir,
  readJsonState,
  writeJsonAtomic,
} from "@buydy/se-agent";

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
  const state = readJsonState(dayPath(dir), { recoverPrev: true });
  if (state.status === "missing") return normalizeOpenMarketBuyDayState(null, now);
  if (state.status === "unreadable") {
    const err = new Error("open-market buy day file is unreadable");
    err.reason = "local_state_unreadable";
    throw err;
  }
  return normalizeOpenMarketBuyDayState(state.value, now);
}

/**
 * @param {{ day: string, buys: Array<object> }} state
 * @param {string} [dir]
 */
export function writeOpenMarketBuyDayState(state, dir) {
  const normalized = normalizeOpenMarketBuyDayState(state, new Date());
  writeJsonAtomic(dayPath(dir), normalized, { keepPrev: true });
  return normalized;
}
