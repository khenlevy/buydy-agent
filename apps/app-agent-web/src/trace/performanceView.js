import { renderViewBar } from "../viewBar.js";
import { NAV_RANGES, pointsInRange } from "../traderFiles.js";

const MODES = [
  { id: "performance", label: "Performance" },
  { id: "value", label: "Account value" },
];

/**
 * Daily points for the graph. Growth comes only from the broker's time-weighted series. Without
 * it (a paper ledger, or before the first read) the account value readings stand alone.
 *
 * @param {{ performance?: { points?: object[] }|null }} portfolio
 * @param {Array<{ at: string, value: number }>} navPoints
 */
export function performancePoints(portfolio, navPoints) {
  const daily = portfolio?.performance?.points;
  if (daily?.length) {
    return daily.map((row) => ({
      at: `${row.date}T00:00:00.000Z`,
      nav: row.nav,
      growth: row.growth,
    }));
  }
  const byDay = new Map(navPoints.map((row) => [row.at.slice(0, 10), row.value]));
  return [...byDay].map(([day, nav]) => ({
    at: `${day}T00:00:00.000Z`,
    nav,
    growth: null,
  }));
}

/**
 * The graph is drawn by the page script from these points. `starts` is where each range begins.
 *
 * @param {ReturnType<typeof performancePoints>} points
 * @param {Date} [now]
 */
export function renderPerformance(points, now = new Date()) {
  const starts = Object.fromEntries(
    NAV_RANGES.map(({ id }) => [id, points.length - pointsInRange(points, id, now).length])
  );
  const data = JSON.stringify({ points, starts }).replace(/</g, "\\u003c");
  return `<div class="perf-head">
        ${renderViewBar(MODES, "performance", "perf")}
        ${renderViewBar(NAV_RANGES, "all", "span")}
      </div>
      <p class="perf-now" data-perf-now>—</p>
      <p class="perf-since" data-perf-since></p>
      <div class="perf-chart" data-perf-chart tabindex="0" role="img" aria-label="Account history by day"></div>
      <script type="application/json" data-perf-data>${data}</script>`;
}
