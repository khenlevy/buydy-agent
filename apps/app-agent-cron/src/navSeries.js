import fs from "node:fs";
import path from "node:path";

const NAV_FILE = "nav.json";
const MAX_POINTS = 800;

const DAY = 24 * 60 * 60 * 1000;

export const NAV_RANGES = Object.freeze([
  { id: "1w", label: "1W" },
  { id: "mtd", label: "MTD" },
  { id: "1m", label: "1M" },
  { id: "3m", label: "3M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
  { id: "all", label: "ALL" },
]);

function finite(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function navPath(dir) {
  return path.join(dir, NAV_FILE);
}

/**
 * Account value readings written beside the book. Each point is the book's net liquidation.
 *
 * @param {string} dir
 * @returns {Array<{ at: string, value: number }>}
 */
export function readNavPoints(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(navPath(dir), "utf8"));
    const points = Array.isArray(parsed?.points) ? parsed.points : [];
    return points
      .map((row) => ({ at: row?.at, value: finite(row?.value) }))
      .filter((row) => row.at && row.value != null && row.value > 0);
  } catch {
    return [];
  }
}

/**
 * The stored series, plus the book's latest account value when it is not already the last point.
 *
 * @param {Array<{ at: string, value: number }>} points
 * @param {{ updatedAt?: string|null, account?: { netLiquidationUsd?: number }|null }|null} book
 */
export function seriesPoints(points, book) {
  const value = finite(book?.account?.netLiquidationUsd);
  const at = book?.updatedAt || null;
  const rows = Array.isArray(points) ? points.slice() : [];
  if (value == null || value <= 0 || !at) return rows;
  const last = rows[rows.length - 1];
  if (last && last.at.slice(0, 10) === at.slice(0, 10) && last.value === value) return rows;
  if (last && last.at === at) return rows;
  return [...rows, { at, value }];
}

/**
 * Append today's account value. The same value on the same day is kept once.
 *
 * @param {string} dir
 * @param {{ netLiquidationUsd?: number }|null} account
 * @param {string} at
 */
export function rememberNav(dir, account, at) {
  const value = finite(account?.netLiquidationUsd);
  if (!dir || value == null || value <= 0 || !at) return readNavPoints(dir);
  const points = readNavPoints(dir);
  const last = points[points.length - 1];
  if (last && last.at.slice(0, 10) === at.slice(0, 10) && last.value === value) return points;
  const next = [...points, { at, value }].slice(-MAX_POINTS);
  const file = navPath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ points: next }, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
  return next;
}

function rangeStart(range, now) {
  const time = now.getTime();
  if (range === "1w") return time - 7 * DAY;
  if (range === "mtd") return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  if (range === "1m") return time - 30 * DAY;
  if (range === "3m") return time - 90 * DAY;
  if (range === "ytd") return Date.UTC(now.getUTCFullYear(), 0, 1);
  if (range === "1y") return time - 365 * DAY;
  return 0;
}

/**
 * Points inside a window. A point just before the window stays, so the line has a start.
 *
 * @param {Array<{ at: string, value: number }>} points
 * @param {string} range
 * @param {Date} [now]
 */
export function pointsInRange(points, range, now = new Date()) {
  const start = rangeStart(range, now);
  const rows = (points || []).filter((row) => Number.isFinite(new Date(row.at).getTime()));
  const inside = rows.filter((row) => new Date(row.at).getTime() >= start);
  if (range === "all" || inside.length === rows.length) return rows;
  const before = rows.filter((row) => new Date(row.at).getTime() < start).pop();
  return before ? [before, ...inside] : inside;
}

/**
 * Change from the first point in the window to the last. Null until there are two readings.
 *
 * @param {Array<{ value: number }>} points
 */
export function windowChange(points) {
  if (!points || points.length < 2) return null;
  const first = points[0].value;
  const last = points[points.length - 1].value;
  if (!first) return null;
  return (last - first) / first;
}
