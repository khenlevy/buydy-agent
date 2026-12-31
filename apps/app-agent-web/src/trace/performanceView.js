import { renderViewBar } from "../viewBar.js";
import { NAV_RANGES, pointsInRange } from "../traderFiles.js";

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
