import fs from "node:fs";
import path from "node:path";
import { transactionDecision } from "@buydy/se-agent";

const DAY_FILE = /^agent-trader-\d{4}-\d{2}-\d{2}\.log$/;
const WINDOW_MS = 10 * 60 * 1000;

/**
 * @param {Map<string, { at: number|null, thesis: string }[]>} map
 * @param {string} symbol
 * @param {number|null} at
 * @param {string} thesis
 */
function push(map, symbol, at, thesis) {
  if (!symbol || !thesis) return;
  if (!map.has(symbol)) map.set(symbol, []);
  map.get(symbol).push({ at, thesis });
}

/**
 * @param {object[]|undefined} records
 * @param {Map<string, { at: number|null, thesis: string }[]>} map
 */
function fromRecords(records, map) {
  for (const rec of records || []) {
    const thesis = transactionDecision(rec);
    const symbol = String(
      rec.symbol || rec.arguments?.buydySymbol || rec.arguments?.symbol || ""
    ).toUpperCase();
    const at = Date.parse(rec.timestamp || rec.time || rec.at || "");
    push(map, symbol, Number.isFinite(at) ? at : null, thesis);
  }
}

/**
 * @param {string} logDir
 * @param {Set<string>} symbols
 * @param {Map<string, { at: number|null, thesis: string }[]>} map
 */
function fromLogs(logDir, symbols, map) {
  if (!logDir || !symbols.size || !fs.existsSync(logDir)) return;
  const files = fs
    .readdirSync(logDir)
    .filter((name) => DAY_FILE.test(name))
    .sort()
    .slice(-14);
  for (const name of files) {
    let text = "";
    try {
      text = fs.readFileSync(path.join(logDir, name), "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.includes('"thesis"')) continue;
      let raw;
      try {
        raw = JSON.parse(line);
      } catch {
        continue;
      }
      const meta = raw?.meta && typeof raw.meta === "object" ? raw.meta : raw;
      const symbol = String(
        meta?.symbol || meta?.arguments?.buydySymbol || meta?.arguments?.symbol || ""
      )
        .trim()
        .toUpperCase();
      if (!symbols.has(symbol)) continue;
      const thesis = transactionDecision(meta);
      const at = Date.parse(raw?.time || raw?.timestamp || meta?.at || "");
      push(map, symbol, Number.isFinite(at) ? at : null, thesis);
    }
  }
}

/**
 * @param {Map<string, { at: number|null, thesis: string }[]>} map
 * @param {object} row
 */
function closest(map, row) {
  const list = map.get(String(row.symbol || "").toUpperCase()) || [];
  const at = Date.parse(row.at || "");
  if (!Number.isFinite(at)) return "";
  let chosen = "";
  let delta = Infinity;
  for (const item of list) {
    if (item.at == null) continue;
    const gap = Math.abs(item.at - at);
    if (gap < delta) {
      delta = gap;
      chosen = item.thesis;
    }
  }
  return chosen && delta <= WINDOW_MS ? chosen : "";
}

/**
 * Fill `why` from the row, then from the same order's audit thesis.
 *
 * @param {object[]} rows
 * @param {{ records?: object[], logDir?: string }} [scope]
 */
export function withDecisionWhy(rows, scope = {}) {
  const missing = rows.filter((row) => !transactionDecision(row));
  if (!missing.length) return rows;
  const symbols = new Set(
    missing.map((row) => String(row.symbol || "").toUpperCase()).filter(Boolean)
  );
  const map = new Map();
  fromRecords(scope.records, map);
  if (missing.some((row) => !closest(map, row))) fromLogs(scope.logDir, symbols, map);
  return rows.map((row) => {
    const why = transactionDecision(row) || closest(map, row);
    return why && why !== row.why ? { ...row, why } : row;
  });
}
