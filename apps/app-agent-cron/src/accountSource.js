/**
 * The book a writing process runs on: its broker mode and account. Files the trace reads
 * (book.json, transactions.json, the cycle_start row) carry it so the trace can keep the
 * real account apart from IBKR paper (dev, a DU account) and the simulated ledger.
 *
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ brokerMode: string|null, accountId: string|null, realMoney: boolean }}
 */
export function bookSource(env = process.env) {
  const brokerMode =
    String(env.AGENT_BROKER_MODE || "")
      .trim()
      .toLowerCase() || null;
  const accountId = brokerMode?.startsWith("ibkr")
    ? String(env.IBKR_ACCOUNT_ID || "")
        .trim()
        .toUpperCase() || null
    : brokerMode;
  return { brokerMode, accountId, realMoney: brokerMode === "ibkr-live" };
}

/**
 * NAV, cash and currency of a broker account summary, for book.json. Null without a summary.
 *
 * @param {{ accountId?: string, currency?: string, cash?: number, netLiquidationUsd?: number }|null} summary
 */
export function accountFigures(summary) {
  if (!summary) return null;
  const num = (value) => (Number.isFinite(value) ? value : null);
  return {
    accountId: summary.accountId || null,
    currency: summary.currency || null,
    cash: num(summary.cash),
    netLiquidationUsd: num(summary.netLiquidationUsd),
  };
}
