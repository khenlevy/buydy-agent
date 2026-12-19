import { hasOpenStockExchange } from "@buydy/se-agent";

const GAP_MS = 5 * 60 * 1000;
let lastPollAt = 0;

export function resetLiveShockPollClock() {
  lastPollAt = 0;
}

/**
 * One quote check, at most every five minutes, and only while a stock
 * exchange is open and the gateway session is ready.
 *
 * There is no HTTP route for this poll yet. Product Mongo is not opened.
 * The return is the existing skip shape plus promoted and cleared at 0.
 */
export async function maybePollLiveShock({
  now = new Date(),
  db,
  broker,
  sessionReady = false,
} = {}) {
  if (!sessionReady || !db || typeof broker?.readLastPrice !== "function") {
    return { skipped: "not-ready", promoted: 0, cleared: 0 };
  }
  if (!hasOpenStockExchange(now)) return { skipped: "closed", promoted: 0, cleared: 0 };
  if (now.getTime() - lastPollAt < GAP_MS) return { skipped: "cadence", promoted: 0, cleared: 0 };
  lastPollAt = now.getTime();
  return pollLiveShock();
}

/**
 * The market-shock route is absent. Callers read `skipped`, `promoted`, and `cleared`.
 */
export async function pollLiveShock() {
  return { skipped: "disclosure_api_unreachable", promoted: 0, cleared: 0 };
}
