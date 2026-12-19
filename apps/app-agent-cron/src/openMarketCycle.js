import {
  attachPrecomputedInputs,
  executeOpenMarketBuy,
  LOCAL_OWNER_USER_ID,
  resolveRiskLimitsFromEnv,
  upsertTraderThesis,
} from "@buydy/se-agent";
import logger from "@buydy/se-logger";
import { projectBuyAudit } from "./audit/auditEvent.js";
import { appendBuyRefusal } from "./buyRefusalFile.js";
import { seatEvictionReason } from "./buyEviction.js";
import { createLotRefusalAlert } from "./lotRefusalAlert.js";
import { consultBuy } from "./traderStateMachine.js";
import { readPicks, writePicks } from "./picksFile.js";
import { recordBrokerTransaction } from "./transactionsFile.js";

const alertOnLotRefusal = createLotRefusalAlert((message, fields) => logger.warn(message, fields));

/**
 * Attach stored decision inputs when prep did not, then place.
 * The buy function does not resolve identifiers itself.
 *
 * @param {object} deps
 * @param {object} row
 */
export async function placePreparedOpenMarketBuy(deps, row) {
  const liveTradeAllowed = await deps.resolveLiveCanTrade();
  const [prepared] = row?.decisionInputs
    ? [row]
    : await attachPrecomputedInputs(deps.dataProvider, [row]);
  return executeOpenMarketBuy({
    row: prepared,
    closeGuardMinutes: deps.closeGuardMinutes,
    broker: deps.broker,
    provider: deps.dataProvider,
    allowOrderPlacement: liveTradeAllowed,
    riskLimits: {
      ...resolveRiskLimitsFromEnv(deps.env),
      haltActive: !liveTradeAllowed || deps.memoryBlocksBuys,
    },
    saveThesis: (thesis) => upsertTraderThesis(thesis, { userId: LOCAL_OWNER_USER_ID }),
  });
}

/**
 * Audit, refusal file, and board eviction for one buy result.
 *
 * @param {object} deps
 * @param {object} buyRes
 */
export async function recordOpenMarketBuy(deps, buyRes) {
  consultBuy(buyRes);
  deps.orderAttempts.push({
    symbol: buyRes?.symbol || null,
    placed: buyRes?.placed === true,
    reason: buyRes?.reason || null,
    reasons: Array.isArray(buyRes?.reasons) ? buyRes.reasons : [],
    error: buyRes?.error || null,
  });
  deps.audit({ kind: "open_market_buy", ...projectBuyAudit(buyRes) });
  alertOnLotRefusal(buyRes);
  try {
    recordBrokerTransaction(buyRes);
  } catch {
    /* blotter write is best-effort */
  }
  if (buyRes?.placed !== true && buyRes?.symbol) {
    try {
      appendBuyRefusal(buyRes);
    } catch {
      /* refusal log is best-effort */
    }
  }
  if (buyRes?.placed === true) {
    await deps.syncBookPositions();
    return;
  }
  const evictionReason = seatEvictionReason(buyRes);
  if (!evictionReason) return;
  const blockedSym = String(buyRes.symbol).toUpperCase();
  const currentPicks = readPicks();
  const filtered = (currentPicks.opportunities || []).filter(
    (row) => String(row?.symbol || "").toUpperCase() !== blockedSym
  );
  if (filtered.length !== (currentPicks.opportunities || []).length) {
    writePicks(filtered, currentPicks.dropped || null, { allowEmpty: true });
    const eviction = {
      reason: evictionReason,
      symbol: blockedSym,
      refusal: buyRes.reason,
      reasons: Array.isArray(buyRes.reasons) ? buyRes.reasons : [],
    };
    deps.audit({ kind: "seat_evicted", ...eviction });
    logger.business("[app-agent-cron] seat-evicted", { action: "seatEvicted", ...eviction });
  }
  await deps.syncBookPositions();
}
