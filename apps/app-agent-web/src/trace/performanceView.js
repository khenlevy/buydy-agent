import { dailyBook } from "@buydy/se-agent";
import { renderViewBar } from "../viewBar.js";
import { NAV_RANGES, pointsInRange, readTransactions } from "../traderFiles.js";
import { localStamp } from "./traceFormat.js";

const MODES = [
  { id: "value", label: "Value" },
  { id: "performance", label: "Performance" },
];

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function money(value) {
  return Number(value).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  });
}

function pct(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${(value * 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function axisText(value, mode) {
  return mode === "value" ? money(value) : pct(value);
}

function lineSvg(rows, mode, benchmark = []) {
  if (rows.length < 2) return "";
  const width = 640;
  const height = 160;
  const pad = 28;
  let min = Math.min(...rows, ...(benchmark.length ? benchmark : [rows[0]]));
  let max = Math.max(...rows, ...(benchmark.length ? benchmark : [rows[0]]));
  if (mode === "performance") {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  if (min === max) {
    min -= Math.abs(min) * 0.01 || 1;
    max += Math.abs(max) * 0.01 || 1;
  }
  const x = (index) => pad + (index / (rows.length - 1)) * (width - pad * 2);
  const y = (value) => pad + (1 - (value - min) / (max - min)) * (height - pad * 2);
  const coords = rows.map((value, index) => [x(index), y(value)]);
  const green = [];
  const red = [];
  for (let index = 0; index < rows.length - 1; index += 1) {
    const start = rows[index];
    const end = rows[index + 1];
    const from = coords[index];
    const to = coords[index + 1];
    const above = mode === "performance" ? start >= 0 && end >= 0 : end >= start;
    const below = mode === "performance" ? start <= 0 && end <= 0 : end < start;
    if (above) green.push([from, to]);
    else if (below) red.push([from, to]);
    else {
      const t = (0 - start) / (end - start);
      const mid = [from[0] + (to[0] - from[0]) * t, y(0)];
      if (start > 0) {
        green.push([from, mid]);
        red.push([mid, to]);
      } else {
        red.push([from, mid]);
        green.push([mid, to]);
      }
    }
  }
  const stroke = (parts, color) =>
    parts.length
      ? `<path d="${parts
          .map(
            ([a, b]) =>
              `M${a[0].toFixed(1)},${a[1].toFixed(1)} L${b[0].toFixed(1)},${b[1].toFixed(1)}`
          )
          .join(" ")}" fill="none" stroke="${color}" stroke-width="2"></path>`
      : "";
  const benchParts = [];
  for (let index = 0; index < benchmark.length - 1; index += 1) {
    benchParts.push([
      [x(index), y(benchmark[index])],
      [x(index + 1), y(benchmark[index + 1])],
    ]);
  }
  const last = coords[coords.length - 1];
  const lastUp = rows[rows.length - 1] >= (mode === "performance" ? 0 : rows[0]);
  const dot = lastUp ? "#7dcea0" : "#ffd0b0";
  const zero =
    mode === "performance"
      ? `<line x1="${pad}" x2="${width - pad}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#2a3646"></line>`
      : "";
  return `<svg viewBox="0 0 ${width} ${height}" role="img">
      ${zero}
      ${stroke(green, "#7dcea0")}
      ${stroke(red, "#ffd0b0")}
      ${stroke(benchParts, "#5FA0FF")}
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.5" fill="${dot}"></circle>
      <text x="${width - 4}" y="14" text-anchor="end">${esc(axisText(max, mode))}</text>
      <text x="${width - 4}" y="${height - 4}" text-anchor="end">${esc(axisText(min, mode))}</text>
    </svg>`;
}

function rebased(points) {
  if (!points || points.length < 2 || !(points[0] > 0)) return [];
  const start = points[0];
  return points.map((value) => value / start - 1);
}

function frame(points, mode, range, now, nav, benchmark = []) {
  const window = pointsInRange(points, range, now);
  const last = window[window.length - 1];
  const change = last ? last.change : null;
  const headline =
    mode === "value" ? (nav == null ? "—" : money(nav)) : change == null ? "—" : pct(change);
  const tone = change == null ? "" : change < 0 ? " down" : change > 0 ? " up" : "";
  const since = window[0]
    ? `Since ${localStamp(window[0].at, "d")}. Earlier days are marked at cost.`
    : "No filled orders yet.";
  const ys = window.map((row) => (mode === "value" ? row.value : row.change));
  const bench =
    mode === "performance" && benchmark.length === window.length ? rebased(benchmark) : [];
  const hidden = mode === "performance" && range === "ytd" ? "" : " hidden";
  return `<div class="perf-frame"${hidden} data-mode="${esc(mode)}" data-span="${esc(range)}">
      <p class="perf-now${tone}">${esc(headline)}</p>
      <p class="perf-since">${since}</p>
      ${lineSvg(ys, mode, bench)}
    </div>`;
}

export function performanceStyles() {
  return `
    section.perf { border: 1px solid #263140; border-left: 2px solid #7dcea0; border-radius: 14px; background: #121820; padding: 14px; margin: 0 0 16px; }
    section.perf .perf-head { display: flex; justify-content: space-between; gap: 12px; align-items: center; margin-bottom: 8px; }
    section.perf .perf-now { margin: 8px 0 0; font-size: 28px; font-weight: 650; letter-spacing: -0.02em; }
    section.perf .perf-now.up { color: #7dcea0; }
    section.perf .perf-now.down { color: #ffd0b0; }
    section.perf .perf-since { margin: 0 0 8px; color: #8b98aa; font-size: 12px; }
    section.perf svg { display: block; width: 100%; height: 160px; }
    section.perf svg text { fill: #8b98aa; font-size: 11px; font-family: inherit; }
    section.perf .perf-ranges { display: flex; justify-content: center; margin-top: 8px; }
  `;
}

/**
 * Daily result of the filled orders against the account value on the book.
 *
 * @param {string} logDir
 * @param {{ positions?: object[], account?: { netLiquidationUsd?: number, cash?: number }|null }|null} book
 * @param {Date} [now]
 */
export function renderPerformance(logDir, book, now = new Date()) {
  const daily = dailyBook({
    positions: book?.positions,
    fills: readTransactions(logDir),
    nav: book?.account?.netLiquidationUsd,
    cash: book?.account?.cash,
  });
  const benchmark = Array.isArray(book?.benchmarkPoints) ? book.benchmarkPoints : [];
  const frames = MODES.flatMap((mode) =>
    NAV_RANGES.map((range) =>
      frame(daily.points, mode.id, range.id, now, book?.account?.netLiquidationUsd, benchmark)
    )
  ).join("");
  return `<section class="perf">
      <div class="perf-head">
        ${renderViewBar(MODES, "performance", "perf")}
      </div>
      ${frames}
      <div class="perf-ranges">${renderViewBar(NAV_RANGES, "ytd", "span")}</div>
    </section>`;
}
