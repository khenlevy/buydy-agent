/**
 * The customer's results with Buydy Agent, from IBKR's daily account series
 * (`{ date: 'YYYY-MM-DD', nav, growth }`, where `growth` is IBKR's time-weighted index).
 * Shared by the agent page, the trader's report to Buydy, and the payment screen.
 */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const round2 = (n) => Math.round(n * 100) / 100;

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
 * Keep only well-formed daily rows, one per day, oldest first.
 *
 * @param {unknown} rows
 * @returns {Array<{ date: string, nav: number, growth: number }>}
 */
export function cleanAgentDaily(rows) {
  if (!Array.isArray(rows)) return [];
  const byDay = new Map();
  for (const row of rows) {
    const date = typeof row?.date === 'string' ? row.date : '';
    const nav = Number(row?.nav);
    const growth = Number(row?.growth);
    if (!DAY_RE.test(date) || !Number.isFinite(nav) || nav < 0 || !(growth > 0))
      continue;
    byDay.set(date, { date, nav, growth });
  }
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** `YYYY-MM-DD` plus whole calendar months, in UTC (Jan 31 + 1 month is Mar 3, as Date does). */
export function addMonthsToDay(day, months) {
  const d = new Date(`${day}T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/**
 * Results since the agent started: account value, money added or taken out, profit in dollars
 * (value less money put in), the time-weighted return, the best profit level reached, and one row
 * per month from the start day (a month ends on its last reading up to the same date a month
 * later; the last one may be partial). Null when fewer than two days are
 * readable, because a single day has no result yet.
 *
 * @param {unknown} daily IBKR daily rows
 * @param {{ startDay?: string|null }} [options] first day that counts (the agent's first connection)
 */
export function agentResultsFromDaily(daily, { startDay = null } = {}) {
  const clean = cleanAgentDaily(daily);
  const from =
    typeof startDay === 'string' && DAY_RE.test(startDay) ? startDay : null;
  const rows = from ? clean.filter((row) => row.date >= from) : clean;
  const invested = moneyPutIn(rows);
  const usable = [];
  for (let i = 0; i < rows.length; i += 1) {
    if (invested[i] == null) break;
    usable.push({
      ...rows[i],
      invested: invested[i],
      profit: rows[i].nav - invested[i],
    });
  }
  if (usable.length < 2) return null;
  const first = usable[0];
  const last = usable.at(-1);
  const monthly = [];
  let k = 1;
  let boundary = addMonthsToDay(first.date, k);
  usable.forEach((row, i) => {
    const next = usable[i + 1];
    if (next && next.date <= boundary) return;
    monthly.push({
      endDay: row.date,
      valueUsd: round2(row.nav),
      profitUsd: round2(row.profit),
    });
    while (next && next.date > boundary) {
      k += 1;
      boundary = addMonthsToDay(first.date, k);
    }
  });
  return {
    startDay: first.date,
    endDay: last.date,
    days: usable.length,
    startValueUsd: round2(first.nav),
    valueUsd: round2(last.nav),
    moneyAddedUsd: round2(last.invested - first.nav),
    profitUsd: round2(last.profit),
    returnPct: round2((last.growth / first.growth - 1) * 100),
    peakProfitUsd: round2(Math.max(0, ...usable.map((row) => row.profit))),
    monthly,
  };
}
