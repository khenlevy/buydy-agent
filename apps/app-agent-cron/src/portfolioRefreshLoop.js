// Single job: keep the portfolio page's own figures fresh (IBKR performance, each holding's day
// change and dividends), apart from the trading cycle. The page must fill in while trading waits
// for Buydy Login, is paused, or is between passes. Display only: it never trades.
import logger from "@buydy/se-logger";
import { openBrokerSession } from "./brokerSession.js";
import { createCycleBroker, createCycleDataProvider } from "./cycle/cycleBroker.js";
import { refreshPortfolio } from "./portfolioFile.js";
import { createAccountResultsReporter } from "./reportAccountResults.js";

const reportToBuydy = createAccountResultsReporter();

/** Each part keeps its own spacing in `refreshPortfolio`; this only wakes it up. */
const TICK_MS = 60 * 1000;
const FIRST_TICK_MS = 15 * 1000;

function hasBuydyToken(env) {
  return Boolean(
    String(env.STOCKS_AGENT_ACCESS_TOKEN || env.STOCKS_AGENT_SERVICE_TOKEN || "").trim()
  );
}

/**
 * One refresh: open the broker session (as a pass does), then refresh what is due. Without a
 * Buydy token the IBKR parts still run; dividends wait for the token.
 */
export async function refreshPortfolioOnce(deps = {}) {
  const env = deps.env || process.env;
  const token = hasBuydyToken(env);
  const dataProvider = (deps.createDataProvider || createCycleDataProvider)({}, env, null);
  const { broker, brokerKind } = (deps.createBroker || createCycleBroker)(
    {},
    env,
    token ? dataProvider : null
  );
  const session = await (deps.openSession || openBrokerSession)({
    broker,
    brokerKind,
    env,
    logger,
  });
  if (!session.ready) {
    logger.info("portfolio page figures wait for the broker", {
      action: "portfolioRefreshWaiting",
      reason: session.reason || "broker_not_ready",
    });
    return { ok: false, reason: session.reason || "broker_not_ready" };
  }
  const portfolio = await (deps.refresh || refreshPortfolio)({
    broker,
    dataProvider: token ? dataProvider : undefined,
  });
  // The daily account series also goes to Buydy, for the customer's results and plan prices.
  if (token) await (deps.reportResults || reportToBuydy)(portfolio?.performance);
  return { ok: true };
}

/**
 * Start the timer. A tick that is still running is not doubled.
 *
 * @returns {{ stop: () => void, tick: () => Promise<void> }}
 */
export function startPortfolioRefreshLoop(deps = {}) {
  let running = false;
  let timer = null;
  let stopped = false;
  async function tick() {
    if (running || stopped) return;
    running = true;
    try {
      await refreshPortfolioOnce(deps);
    } catch (error) {
      logger.warn("portfolio page figures not refreshed", {
        action: "portfolioRefreshFailed",
        reason: "refresh_tick_failed",
        error: error?.message || String(error),
      });
    } finally {
      running = false;
    }
  }
  function schedule(ms) {
    if (stopped) return;
    timer = setTimeout(async () => {
      await tick();
      schedule(deps.tickMs ?? TICK_MS);
    }, ms);
    timer.unref?.();
  }
  schedule(deps.firstTickMs ?? FIRST_TICK_MS);
  return {
    tick,
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
