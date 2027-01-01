import { renderViewBar } from "../viewBar.js";
import { moneyPutIn } from "@buydy/iso-business-types/agentPlans";
import { NAV_RANGES, pointsInRange } from "../traderFiles.js";

export { moneyPutIn };

function localDay(now) {
  const d = now instanceof Date ? now : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * One point per day: account value, cash included, and money put in less money taken out.
 * Gain is value - invested; the percent is gain / invested. The live account value replaces
 * (or follows) IBKR's last daily reading, so the line ends where the account-value tile stands;
 * money moved in or out today is not known yet, so today keeps the last day's money put in.
 * Without IBKR's daily series there is no money-put-in figure, so there are no points.
 *
 * @param {{ performance?: { points?: object[] }|null }} portfolio
 * @param {number|null} [liveValue] account value now
 * @param {Date} [now]
 * @returns {Array<{ at: string, nav: number, invested: number }>}
 */
export function performancePoints(portfolio, liveValue = null, now = new Date()) {
  const daily = portfolio?.performance?.points || [];
  const invested = moneyPutIn(daily);
  const points = [];
  daily.forEach((row, i) => {
    if (invested[i] == null) return;
    points.push({ day: row.date, nav: Number(row.nav), invested: invested[i] });
  });
  const live = Number(liveValue);
  const last = points.at(-1);
  if (last && liveValue != null && Number.isFinite(live) && live > 0) {
    const today = localDay(now);
    if (last.day === today) last.nav = live;
    else if (last.day < today) points.push({ day: today, nav: live, invested: last.invested });
  }
  return points.map(({ day, nav, invested: put }) => ({
    at: `${day}T00:00:00.000Z`,
    nav,
    invested: put,
  }));
}

/**
 * Today's change of the whole account, cash included: the account value now against the last
 * daily reading before today, less money put in or taken out since. Null without both.
 *
 * @param {ReturnType<typeof performancePoints>} points
 * @param {Date} [now]
 * @returns {{ usd: number, pct: number }|null}
 */
export function todayChange(points, now = new Date()) {
  const today = `${localDay(now)}T00:00:00.000Z`;
  const last = points.at(-1);
  const prev = points.filter((row) => row.at < today).at(-1);
  if (!last || !prev || last.at !== today || !(prev.nav > 0)) return null;
  const usd = last.nav - prev.nav - (last.invested - prev.invested);
  return { usd, pct: usd / prev.nav };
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
        ${renderViewBar(NAV_RANGES, "all", "span")}
      </div>
      <p class="perf-now" data-perf-now>—</p>
      <p class="perf-since" data-perf-since></p>
      <div class="perf-chart" data-perf-chart tabindex="0" role="img" aria-label="Gain on money put in, by day"></div>
      <script type="application/json" data-perf-data>${data}</script>`;
}
