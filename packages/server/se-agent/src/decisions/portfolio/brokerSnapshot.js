async function readAccountAndPositions(broker, hasSummary, hasPositions) {
  const [rawAccount, rawPositions] = await Promise.all([
    hasSummary ? broker.getAccountSummary() : Promise.resolve({}),
    hasPositions ? broker.getPositions() : Promise.resolve([]),
  ]);
  return {
    account: rawAccount || {},
    positions: Array.isArray(rawPositions) ? rawPositions : [],
  };
}

/** Working orders. On the execution path a failed read throws: an unknown order book must not size or exit. */
async function readOpenOrders(broker, strict) {
  if (typeof broker?.listOpenOrders !== "function") return [];
  try {
    const rows = await broker.listOpenOrders();
    return Array.isArray(rows) ? rows : [];
  } catch (error) {
    if (strict) throw error;
    return [];
  }
}

/**
 * Shared broker account + positions + openOrders loader.
 * When `throwOnAccountError` is `true` (execution path), account/position errors propagate
 * instead of silently substituting `{}` so no order sizes against guessed equity, and an
 * unreadable order book throws too, so no exit runs blind to a working stop.
 *
 * @param {object} broker
 * @param {{ throwOnAccountError?: boolean, fallbackStartingCashUsd?: number|null }} [options]
 */
export async function loadBrokerPortfolioSnapshot(broker, options = {}) {
  const { throwOnAccountError = false, fallbackStartingCashUsd = null } = options;
  const hasSummary = typeof broker?.getAccountSummary === "function";
  const hasPositions = typeof broker?.getPositions === "function";
  let account = {};
  let positions = [];

  if (hasSummary || hasPositions) {
    try {
      ({ account, positions } = await readAccountAndPositions(broker, hasSummary, hasPositions));
    } catch (error) {
      if (throwOnAccountError) throw error;
      account = {};
      positions = [];
    }
  } else if (fallbackStartingCashUsd != null) {
    account = { startingCashUsd: fallbackStartingCashUsd };
  }

  const openOrders = await readOpenOrders(broker, throwOnAccountError);
  return { account, positions, openOrders, strictAccount: hasSummary };
}
