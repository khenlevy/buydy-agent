/**
 * One local JSON store for the trading agent.
 *
 * Rewrites go to a temp file, are flushed, then renamed over the live file.
 * Must-survive files also keep the previous good copy as `<name>.prev`.
 * A torn last line on a JSONL file is dropped; a line that does not parse is skipped.
 */
import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";

/** Files whose loss can double an order or hide a holding. */
export const MUST_SURVIVE_FILES = Object.freeze([
  "book.json",
  "transactions.json",
  "pending-orders.json",
  "sale-cooldowns.json",
  "open-market-buys-day.json",
]);

const DISK_FLOOR_BYTES = 256 * 1024 * 1024;

function prevPath(filePath) {
  return `${filePath}.prev`;
}

function parseJson(text) {
  return JSON.parse(text);
}

function readParsed(filePath) {
  if (!fs.existsSync(filePath)) return { status: "missing", value: null };
  try {
    return { status: "ok", value: parseJson(fs.readFileSync(filePath, "utf8")) };
  } catch (error) {
    return { status: "unreadable", value: null, error };
  }
}

function fsyncFile(filePath) {
  const fd = fs.openSync(filePath, "r");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function fsyncDir(dir) {
  try {
    const fd = fs.openSync(dir, "r");
    try {
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    /* directory fsync is best-effort on filesystems that refuse it */
  }
}

function keepPrevious(filePath) {
  const live = readParsed(filePath);
  if (live.status !== "ok") return;
  const prev = prevPath(filePath);
  fs.copyFileSync(filePath, prev);
  fsyncFile(prev);
}

/**
 * @param {string} filePath
 * @param {unknown} value
 * @param {{ keepPrev?: boolean }} [options]
 */
export function writeJsonAtomic(filePath, value, options = {}) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  const body = `${JSON.stringify(value, null, 2)}\n`;
  const fd = fs.openSync(tmp, "w");
  try {
    fs.writeSync(fd, body);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  if (options.keepPrev) keepPrevious(filePath);
  fs.renameSync(tmp, filePath);
  fsyncDir(dir);
}

/**
 * @param {string} filePath
 * @param {{ recoverPrev?: boolean }} [options]
 * @returns {{ status: "ok"|"missing"|"recovered"|"unreadable", value: unknown }}
 */
export function readJsonState(filePath, options = {}) {
  const live = readParsed(filePath);
  if (live.status === "ok" || live.status === "missing") return live;
  if (options.recoverPrev) {
    const prev = readParsed(prevPath(filePath));
    if (prev.status === "ok") {
      logger.warn("local state recovered from the previous copy", {
        action: "localStateRecovered",
        reason: "local_state_recovered_from_prev",
        file: path.basename(filePath),
      });
      return { status: "recovered", value: prev.value };
    }
  }
  logger.warn("local state file is unreadable", {
    action: "localStateUnreadable",
    reason: "local_state_unreadable",
    file: path.basename(filePath),
  });
  return { status: "unreadable", value: null };
}

/**
 * Parsed JSON, or null when the file is missing or unreadable after recovery.
 * Safety callers that must not treat unreadable as empty use `readJsonState`.
 *
 * @param {string} filePath
 * @returns {unknown}
 */
export function readJsonRecovered(filePath) {
  const state = readJsonState(filePath, { recoverPrev: true });
  if (state.status === "ok" || state.status === "recovered") return state.value;
  return null;
}

function completeLines(text) {
  if (!text) return { lines: [], torn: false };
  const torn = !text.endsWith("\n");
  const parts = text.split("\n");
  if (torn) parts.pop();
  else if (parts[parts.length - 1] === "") parts.pop();
  return { lines: parts, torn };
}

/**
 * Drop a torn last line. Complete lines stay, including ones that do not parse.
 *
 * @param {string} filePath
 * @returns {boolean} true when a torn tail was removed
 */
export function repairJsonlTail(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const text = fs.readFileSync(filePath, "utf8");
  const { lines, torn } = completeLines(text);
  if (!torn) return false;
  const next = lines.length ? `${lines.join("\n")}\n` : "";
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, next, "utf8");
  fsyncFile(tmp);
  fs.renameSync(tmp, filePath);
  logger.warn("torn JSONL tail dropped", {
    action: "jsonlTailRepaired",
    reason: "jsonl_torn_tail",
    file: path.basename(filePath),
  });
  return true;
}

/**
 * @param {string} filePath
 * @returns {object[]}
 */
export function readJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const { lines } = completeLines(fs.readFileSync(filePath, "utf8"));
  const rows = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      /* a bad complete line is skipped; the rest of the file still reads */
    }
  }
  return rows;
}

/**
 * @param {string} filePath
 * @param {object|object[]} rows
 */
export function appendJsonl(filePath, rows) {
  const list = Array.isArray(rows) ? rows : [rows];
  if (!list.length) return;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  repairJsonlTail(filePath);
  const body = `${list.map((row) => JSON.stringify(row)).join("\n")}\n`;
  fs.appendFileSync(filePath, body, "utf8");
}

/**
 * Keep the newest bytes of a JSONL file, starting on a line boundary.
 *
 * @param {string} filePath
 * @param {number} maxBytes
 * @returns {boolean}
 */
export function capJsonl(filePath, maxBytes) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (stat.size <= maxBytes) return false;
  const text = fs.readFileSync(filePath, "utf8");
  const slice = text.slice(text.length - maxBytes);
  const cut = slice.indexOf("\n");
  const kept = cut >= 0 ? slice.slice(cut + 1) : "";
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, kept.endsWith("\n") || kept === "" ? kept : `${kept}\n`, "utf8");
  fsyncFile(tmp);
  fs.renameSync(tmp, filePath);
  return true;
}

function freeBytes(dir) {
  const stat = fs.statfsSync(dir);
  return Number(stat.bavail) * Number(stat.bsize);
}

/**
 * Boot and per-cycle check of the profile directory.
 * Missing must-survive files are fine on a first run. Unreadable ones are not.
 *
 * @param {string} dir
 * @returns {{ ok: boolean, reasons: string[], recovered: string[], unreadable: string[] }}
 */
export function inspectLocalSafetyState(dir) {
  const reasons = [];
  const recovered = [];
  const unreadable = [];
  if (!dir) {
    return { ok: false, reasons: ["local_dir_missing"], recovered, unreadable };
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
  } catch {
    reasons.push("local_dir_unwritable");
  }
  try {
    if (freeBytes(dir) < DISK_FLOOR_BYTES) reasons.push("local_disk_full");
  } catch {
    reasons.push("local_disk_unknown");
  }
  for (const name of MUST_SURVIVE_FILES) {
    const state = readJsonState(path.join(dir, name), { recoverPrev: true });
    if (state.status === "recovered") recovered.push(name);
    if (state.status === "unreadable") {
      unreadable.push(name);
      reasons.push("local_state_unreadable");
    }
  }
  for (const name of ["buy-refusals.jsonl", "seat-changes-shadow.jsonl"]) {
    try {
      repairJsonlTail(path.join(dir, name));
    } catch (error) {
      logger.warn("JSONL tail repair failed", {
        action: "jsonlTailRepairFailed",
        reason: "jsonl_tail_repair_failed",
        file: name,
        error: error?.message || String(error),
      });
    }
  }
  const unique = [...new Set(reasons)];
  if (unique.length) {
    logger.warn("local safety state refused order placement", {
      action: "localStateBootFailed",
      reason: unique[0],
      reasons: unique.join(","),
      files: unreadable.join(","),
    });
  }
  return { ok: unique.length === 0, reasons: unique, recovered, unreadable };
}
