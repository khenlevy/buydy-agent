import fs from "node:fs";
import path from "path";
import { filterSensitiveData } from "./filterSensitiveData.js";
import { isDebugEnabled } from "./writeJsonLine.js";

/**
 * Daily NDJSON file with the disclosure retention rules:
 * keep the newest N day files (default 3) and delete the rest;
 * optional per-file byte cap deletes today's file and starts it empty.
 *
 * Each call returns an isolated sink (its own stream). Disclosure and the
 * trader share this module and only differ by prefix, directory, and env.
 *
 * @param {{
 *   filePrefix: string,
 *   extension?: string,
 *   extraPrunePatterns?: RegExp[],
 *   resolveDir: () => string,
 *   resolveMaxDayFiles?: () => number,
 *   resolveMaxFileBytes?: () => number | null,
 * }} options
 */
export function createDailyJsonFileSink(options) {
  const filePrefix = options.filePrefix;
  const extension = options.extension || ".log";
  const extraPrunePatterns = options.extraPrunePatterns || [];
  const fileExtension = extension.startsWith(".") ? extension : `.${extension}`;
  const dayName = new RegExp(`^${filePrefix}-\\d{4}-\\d{2}-\\d{2}\\${fileExtension}$`);

  let currentDate = "";
  let currentStream = null;
  let logicalFileBytes = 0;

  function maxDayFilesToKeep() {
    const n = options.resolveMaxDayFiles?.();
    if (!Number.isFinite(n) || n < 1) return 3;
    return Math.min(n, 365);
  }

  function maxFileBytesLimit() {
    const n = options.resolveMaxFileBytes?.();
    if (n == null || !Number.isFinite(n) || n <= 0) return null;
    return n;
  }

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function dayLogPath(dir, day) {
    return path.join(dir, `${filePrefix}-${day}${fileExtension}`);
  }

  function ensureLogDir(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      // stdout via se-logger continues
    }
  }

  function rotateOldFiles(dir) {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => dayName.test(f) || extraPrunePatterns.some((re) => re.test(f)));
      const dated = files
        .map((name) => {
          const match = name.match(/(\d{4}-\d{2}-\d{2})/);
          return match ? { name, day: match[1] } : null;
        })
        .filter(Boolean);
      const days = [...new Set(dated.map((row) => row.day))].sort().reverse();
      const kept = new Set(days.slice(0, maxDayFilesToKeep()));
      for (const row of dated) {
        if (kept.has(row.day)) continue;
        fs.unlinkSync(path.join(dir, row.name));
      }
    } catch {
      // silent
    }
  }

  function closeCurrentStreamQuietly() {
    if (!currentStream) return;
    try {
      currentStream.end();
    } catch {
      // silent
    }
    currentStream = null;
  }

  function maybeRotateOversizedDayFile(dir, today, lineByteLength) {
    const cap = maxFileBytesLimit();
    if (!cap) return;
    const filePath = dayLogPath(dir, today);
    const streamCoversToday = Boolean(currentStream) && currentDate === today;
    const baseBytes = streamCoversToday
      ? logicalFileBytes
      : (() => {
          try {
            return fs.statSync(filePath).size;
          } catch {
            return 0;
          }
        })();
    if (baseBytes + lineByteLength <= cap) return;
    closeCurrentStreamQuietly();
    try {
      fs.unlinkSync(filePath);
    } catch {
      try {
        fs.truncateSync(filePath, 0);
      } catch {
        // skip file for this append only
      }
    }
    logicalFileBytes = 0;
  }

  function getStream() {
    const dir = options.resolveDir();
    const today = todayStr();
    if (today === currentDate && currentStream) return currentStream;
    closeCurrentStreamQuietly();
    ensureLogDir(dir);
    rotateOldFiles(dir);
    const filePath = dayLogPath(dir, today);
    logicalFileBytes = 0;
    try {
      logicalFileBytes = fs.statSync(filePath).size;
    } catch {
      logicalFileBytes = 0;
    }
    try {
      currentStream = fs.createWriteStream(filePath, { flags: "a" });
      currentStream.on("error", () => {
        currentStream = null;
      });
      currentDate = today;
    } catch {
      currentStream = null;
      currentDate = today;
    }
    return currentStream;
  }

  /**
   * @param {string} level
   * @param {string} message
   * @param {*} [meta]
   */
  function appendLine(level, message, meta) {
    if (level === "debug" && !isDebugEnabled()) return;
    const time = new Date().toISOString();
    const entry = { time, level, message };
    if (meta !== undefined) entry.meta = filterSensitiveData(meta);
    const line = JSON.stringify(entry) + "\n";
    const lineBytes = Buffer.byteLength(line, "utf8");
    const dir = options.resolveDir();
    const today = todayStr();
    maybeRotateOversizedDayFile(dir, today, lineBytes);
    const stream = getStream();
    if (!stream) return;
    try {
      stream.write(line);
      logicalFileBytes += lineBytes;
    } catch {
      // never crash
    }
  }

  return { appendLine, dayLogPath: (day) => dayLogPath(options.resolveDir(), day || todayStr()) };
}
