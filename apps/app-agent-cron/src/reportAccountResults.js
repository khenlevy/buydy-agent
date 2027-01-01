// Send the account's daily value and growth (IBKR's performance series from the portfolio file)
// to Buydy, where the payment screen shows the customer's results since the agent started and
// prices the plans on them. Only a client start has the HTTP state backend; the owner's agent
// keeps its state in its own Mongo and sends nothing.
import logger from "@buydy/se-logger";
import { httpAgentState } from "@buydy/se-agent";

/**
 * One reporter per process. It sends when the portfolio file holds a performance series newer
 * than the last one sent, so once per IBKR performance refresh at most.
 *
 * @param {{ state?: () => { reportAccountDaily?: Function } | null }} [deps]
 */
export function createAccountResultsReporter(deps = {}) {
  const state = deps.state || httpAgentState;
  let sentFor = null;
  return async function reportAccountResults(performance) {
    const client = state();
    const points = performance?.points;
    const updatedAt = performance?.updatedAt || null;
    if (typeof client?.reportAccountDaily !== "function")
      return { sent: false, reason: "no_http_state" };
    if (!Array.isArray(points) || !points.length || !updatedAt) {
      return { sent: false, reason: "no_performance" };
    }
    if (updatedAt === sentFor) return { sent: false, reason: "already_sent" };
    const daily = points.map((row) => ({ date: row.date, nav: row.nav, growth: row.growth }));
    try {
      await client.reportAccountDaily(daily);
      sentFor = updatedAt;
      return { sent: true, days: daily.length };
    } catch (error) {
      // A frozen agent still reports (the API accepts results from an ended token); a 401 here
      // means the token was revoked or replaced. The next refresh tries again.
      logger.warn("account results not sent to Buydy", {
        action: "accountResultsReportFailed",
        reason: error?.statusCode === 401 ? "buydy_token_refused" : "report_failed",
        statusCode: error?.statusCode || null,
        days: daily.length,
        error: error?.message || String(error),
      });
      return { sent: false, reason: "report_failed" };
    }
  };
}
