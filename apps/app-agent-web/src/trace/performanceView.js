import { renderViewBar } from "../viewBar.js";
import { NAV_RANGES, pointsInRange } from "../traderFiles.js";

const MODES = [
  { id: "gain", label: "Gain" },
  { id: "performance", label: "Performance" },
  { id: "value", label: "Account value" },
];

/**
 * Money put in, less money taken out, up to each day. IBKR's daily series gives the account value
 * and the time-weighted growth; the part of a day's value change that the day's return does not
 * explain is money moved in or out: flow = nav - previousNav * growth / previousGrowth. The first
 * day's value counts as put in. Any missing reading makes that day and every later one null.
 *
 * @param {Array<{ nav: number|null, growth: number|null }>} daily
 * @returns {Array<number|null>}
 */
export function moneyPutIn(daily) {
  const out = [];
  let total = 0;
  let broken = false;
  daily.forEach((row, i) => {
    const nav = row?.nav == null ? NaN : Number(row.nav);
    const growth = row?.growth == null ? NaN : Number(row.growth);
    if (broken || !Number.isFinite(nav) || !(growth > 0)) {
      broken = true;
      out.push(null);
      return;
    }
    if (i === 0) total = nav;
    else {
      const prev = daily[i - 1];
      total += nav - Number(prev.nav) * (growth / Number(prev.growth));
    }
    out.push(total);
  });
  return out;
}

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
    const invested = moneyPutIn(daily);
    return daily.map((row, i) => ({
      at: `${row.date}T00:00:00.000Z`,
      nav: row.nav,
      growth: row.growth,
      invested: invested[i],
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
        ${renderViewBar(MODES, "gain", "perf")}
        ${renderViewBar(NAV_RANGES, "all", "span")}
      </div>
      <p class="perf-now" data-perf-now>—</p>
      <p class="perf-since" data-perf-since></p>
      <div class="perf-chart" data-perf-chart tabindex="0" role="img" aria-label="Account history by day"></div>
      <script type="application/json" data-perf-data>${data}</script>`;
}
