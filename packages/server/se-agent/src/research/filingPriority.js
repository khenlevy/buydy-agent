/**
 * Filing priority uses only an announced earnings report date.
 * Publication dates and fiscal-year estimates do not qualify.
 */

const DATE_KEY = /^(\d{4}-\d{2}-\d{2})/;

/** Calendar day of `now` in UTC. A report dated today is still ahead. */
export function utcDateKey(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

/**
 * @param {unknown} value
 * @param {Date} [now]
 * @returns {string | null} YYYY-MM-DD when the announced report date is today or later
 */
export function futureEarningsReportDate(value, now = new Date()) {
  const match = DATE_KEY.exec(String(value || "").trim());
  if (!match) return null;
  const day = match[1];
  if (day < utcDateKey(now)) return null;
  return day;
}

/**
 * Read EODHD `/calendar/earnings` rows. Only `report_date` counts.
 * The period field `date` is not a report date and is ignored.
 *
 * @param {unknown} payload
 * @param {Date} [now]
 * @returns {Record<string, string>}
 */
export function confirmedEarningsBySymbol(payload, now = new Date()) {
  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.earnings)
      ? payload.earnings
      : [];
  /** @type {Record<string, string>} */
  const out = {};
  for (const row of rows) {
    const symbol = String(row?.code || row?.symbol || "")
      .trim()
      .toUpperCase();
    const due = futureEarningsReportDate(row?.report_date ?? row?.reportDate, now);
    if (!symbol || !symbol.includes(".") || !due) continue;
    if (!out[symbol] || due < out[symbol]) out[symbol] = due;
  }
  return out;
}

/**
 * One calendar request for announced report dates. An empty map means no priority.
 *
 * @param {{ now?: Date, fetchFn?: typeof fetch, token?: string }} [options]
 */
export async function fetchAnnouncedEarningsReportDates(options = {}) {
  const token =
    options.token || process.env.API_EODHD_API_TOKEN || process.env.EODHD_API_TOKEN || "";
  if (!token) return {};
  const now = options.now instanceof Date ? options.now : new Date();
  const from = utcDateKey(now);
  const to = utcDateKey(new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000));
  const url = `https://eodhistoricaldata.com/api/calendar/earnings?from=${from}&to=${to}&api_token=${encodeURIComponent(token)}&fmt=json`;
  const fetchFn = options.fetchFn || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetchFn(url, { signal: controller.signal });
    if (!response?.ok) return {};
    const body = await response.json();
    return confirmedEarningsBySymbol(body, now);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}
