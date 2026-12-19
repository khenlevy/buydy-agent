const CHICAGO = "America/Chicago";

/**
 * Hour 0–23 in America/Chicago. Midnight is 0.
 *
 * @param {Date} [now]
 */
export function chicagoHour(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CHICAGO,
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const raw = Number(parts.find((part) => part.type === "hour")?.value);
  if (!Number.isFinite(raw)) return 0;
  return raw === 24 ? 0 : raw;
}

/**
 * 00:00 through 08:59 Chicago. The Mac is usually idle then.
 *
 * @param {Date} [now]
 */
export function isChicagoNight(now = new Date()) {
  const hour = chicagoHour(now);
  return hour >= 0 && hour < 9;
}

/**
 * Day value, or 20% more from midnight until 09:00 Chicago.
 *
 * @param {number} dayValue
 * @param {Date} [now]
 */
export function scaleAtNight(dayValue, now = new Date()) {
  const value = Number(dayValue);
  if (!Number.isFinite(value)) return dayValue;
  if (!isChicagoNight(now)) return value;
  return Math.round(value * 1.2);
}

/**
 * Step, tool, and token caps for one pass. The context window is not scaled.
 *
 * @param {Date} [now]
 * @param {{ maxIterations?: number, maxToolCallsPerRun?: number, maxTokensPerRun?: number }} [day]
 */
export function nightQuotas(now = new Date(), day = {}) {
  return {
    maxIterations: scaleAtNight(day.maxIterations ?? 20, now),
    maxToolCallsPerRun: scaleAtNight(day.maxToolCallsPerRun ?? 26, now),
    maxTokensPerRun: scaleAtNight(day.maxTokensPerRun ?? 176_000, now),
  };
}
