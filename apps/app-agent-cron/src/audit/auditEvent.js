import { settlePass } from "@buydy/se-agent";
import { appendAgentAuditLog } from "./appendAgentAuditLog.js";

const FIELDS = {
  cycle_start: [
    "brokerKind",
    "dataProviderKind",
    "allowOrderPlacement",
    "nextViewId",
    "liveRuleCount",
    "avoidCount",
    "ibkrReady",
    "executionBroker",
    "haltActive",
    "realMoney",
    "liveArmed",
    "liveGateReasons",
    "positionScope",
    "accountId",
  ],
  llm: [
    "phase",
    "iteration",
    "durationMs",
    "error",
    "stopReason",
    "closeGuard",
    "replyCap",
    "text",
    "thinking",
  ],
  tool: [
    "name",
    "ok",
    "durationMs",
    "error",
    "resultSummary",
    "action",
    "state",
    "summary",
    "traffic",
    "matchedCount",
    "listedSymbols",
    "arguments",
  ],
  cycle_failed: ["durationMs", "error", "failure", "brokerKind"],
  cycle: [
    "durationMs",
    "provider",
    "model",
    "brokerKind",
    "allowOrderPlacement",
    "stopReason",
    "iterations",
    "toolCount",
    "read",
    "write",
    "stepCap",
    "toolCap",
    "textCap",
    "answer",
    "caseSymbol",
    "caseStatus",
    "caseReason",
    "nextSymbol",
    "nextEligibleAt",
  ],
  policy: [
    "durationMs",
    "nextViewId",
    "liveReasonCodes",
    "liveRuleCount",
    "avoidCount",
    "cycleCount",
    "opportunities",
    "droppedOpportunity",
    "investigating",
    "nextFocus",
    "caseSymbol",
    "caseStatus",
    "caseReason",
    "nextSymbol",
    "halt",
  ],
  open_market_buy: [
    "symbol",
    "placed",
    "reason",
    "reasons",
    "inputs",
    "thesis",
    "error",
    "exchange",
    "marketOpen",
    "waiting",
    "belowZone",
    "unconfirmed",
    "due",
    "screenCount",
    "boardRowCount",
    "preopenScreenRowCount",
    "fetchFallbackRowCount",
    "mergedRowCount",
    "callToolStallCount",
    "missingReadinessMask",
    "readinessSymbol",
    "planGap",
    "planInputs",
    "requestedShares",
    "lotSize",
    "minSize",
  ],
  open_market_sell: [
    "symbol",
    "action",
    "placed",
    "reason",
    "reasons",
    "thesis",
    "error",
    "exchange",
    "marketOpen",
    "brokerProtected",
    "brokerStop",
    "cancel",
    "recentExit",
    "order",
    "orderId",
  ],
  live_shock: ["skipped", "promoted", "cleared", "watched", "checked", "quoteFailures", "error"],
  index_load: ["ok", "count", "error"],
  persist: ["error"],
  book_integrity: ["critical", "warn", "info", "settled"],
};

/**
 * Keep only the fields this kind is allowed to store.
 *
 * @param {string} kind
 * @param {object} [fields]
 */
export function pickAuditFields(kind, fields = {}) {
  const allowed = FIELDS[kind];
  if (!allowed) return {};
  const picked = {};
  for (const key of allowed) {
    if (fields[key] !== undefined) picked[key] = fields[key];
  }
  return picked;
}

/**
 * @param {number|string|null|undefined} value
 */
function finiteOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The only projection of a tool trace into the audit line.
 *
 * @param {object} [trace]
 */
/** Leading snake_case code of a named failure (`screen_timeout: GET ...`), else null. */
function failureReasonOf(error) {
  const match = /^([a-z]+(?:_[a-z]+)+):/.exec(String(error || ""));
  return match ? match[1] : null;
}

export function projectToolAudit(trace = {}) {
  const args = trace.arguments || {};
  const row = {
    name: trace.name,
    // `name` prints as [POTENTIAL_SECRET] for long tool ids; `tool` is a logger-safe key.
    tool: trace.name || null,
    reason: trace.ok === false ? failureReasonOf(trace.error) : null,
    ok: trace.ok !== false,
    durationMs: trace.durationMs,
    error: trace.error || null,
    resultSummary: trace.resultSummary || null,
    action: trace.action || null,
    state: trace.state || null,
    summary: trace.summary ? String(trace.summary).slice(0, 420) : null,
    traffic: Array.isArray(trace.traffic)
      ? trace.traffic.slice(0, 8).map((hop) => ({
          kind: hop.kind === "db" ? "db" : "api",
          method: hop.method || null,
          path: hop.path ? String(hop.path).slice(0, 220) : null,
          status: finiteOrNull(hop.status),
          collection: hop.collection || null,
          op: hop.op || null,
          ms: finiteOrNull(hop.ms),
        }))
      : [],
    arguments: {
      buydySymbol:
        args.buydySymbol ||
        args.symbol ||
        (Array.isArray(args.symbols) ? args.symbols[0] : null) ||
        null,
      side: args.side || null,
      type: args.type || null,
      viewId: args.viewId || null,
      outcome: args.outcome || null,
      oneLiner: args.oneLiner ? String(args.oneLiner).slice(0, 180) : null,
      quantity: finiteOrNull(args.quantity) ?? finiteOrNull(args.qty),
      limitPrice: finiteOrNull(args.limitPrice) ?? finiteOrNull(args.price),
    },
  };
  if (trace.name === "screen_stocks_heatmap") {
    row.matchedCount = finiteOrNull(trace.matchedCount);
    row.listedSymbols = Array.isArray(trace.listedSymbols)
      ? trace.listedSymbols.slice(0, 8000)
      : [];
  }
  return row;
}

/**
 * Shared order fields for a buy or a sell.
 *
 * @param {object} [result]
 */
export function projectOrderAudit(result = {}) {
  return {
    symbol: result.symbol || null,
    placed: result.placed === true,
    reason: result.reason || null,
    reasons: Array.isArray(result.reasons) ? result.reasons : [],
    error: result.error || null,
    exchange: result.session?.exchange || null,
    marketOpen: result.session?.isOpen === true,
  };
}

/**
 * @param {object} [buyRes]
 */
export function projectBuyAudit(buyRes = {}) {
  return {
    ...projectOrderAudit(buyRes),
    inputs: buyRes.inputs || null,
    thesis: buyRes.thesis || null,
    waiting: Array.isArray(buyRes.waiting) ? buyRes.waiting : [],
    belowZone: Array.isArray(buyRes.belowZone) ? buyRes.belowZone : [],
    unconfirmed: Array.isArray(buyRes.unconfirmed) ? buyRes.unconfirmed : [],
    due: Array.isArray(buyRes.due) ? buyRes.due : [],
    screenCount: buyRes.screenCount ?? null,
    boardRowCount: buyRes.boardRowCount ?? null,
    preopenScreenRowCount: buyRes.preopenScreenRowCount ?? null,
    fetchFallbackRowCount: buyRes.fetchFallbackRowCount ?? null,
    mergedRowCount: buyRes.mergedRowCount ?? null,
    callToolStallCount: buyRes.callToolStallCount ?? null,
    missingReadinessMask: buyRes.missingReadinessMask ?? null,
    readinessSymbol: buyRes.readinessSymbol ?? null,
    planGap: buyRes.planGap ?? null,
    planInputs: buyRes.planInputs ?? null,
    requestedShares: buyRes.requestedShares,
    lotSize: buyRes.lotSize,
    minSize: buyRes.minSize,
  };
}

/**
 * @param {object} [sellRes]
 */
export function projectSellAudit(sellRes = {}) {
  return {
    ...projectOrderAudit(sellRes),
    action: sellRes.action || null,
    thesis: sellRes.thesis || null,
    brokerProtected: sellRes.brokerProtected === true ? true : undefined,
    brokerStop: sellRes.brokerStop || undefined,
    priceSource: sellRes.priceSource || undefined,
    checkedPrice: sellRes.checkedPrice ?? undefined,
    rejectedLivePrice: sellRes.rejectedLivePrice ?? undefined,
    skippedExitReasons: sellRes.skippedExitReasons || undefined,
    cancel: sellRes.cancel || undefined,
    recentExit: sellRes.recentExit || undefined,
    order: sellOrderFacts(sellRes.order),
    orderId: sellOrderId(sellRes.fill),
  };
}

/** Quantity and prices of a sent exit (no account ids), so a scan can audit repeats. */
function sellOrderFacts(order) {
  if (!order || typeof order !== "object") return undefined;
  return {
    side: order.side || null,
    quantity: order.quantity ?? null,
    limitPrice: order.limitPrice ?? null,
    nativeLimitPrice: order.nativeLimitPrice ?? null,
    tif: order.tif || null,
  };
}

function sellOrderId(fill) {
  const id = fill?.orderId ?? fill?.ibkrOrderId ?? fill?.order_id ?? null;
  return id == null ? undefined : String(id);
}

/**
 * The case fields shared by the cycle-done line and the policy line.
 *
 * @param {object} [result]
 */
export function caseOutcome(result = {}) {
  const settled = settlePass(result);
  const closed = result.researchClose || {};
  return {
    caseSymbol: closed.symbol || null,
    caseStatus: closed.status || null,
    caseReason: closed.reason || null,
    nextSymbol: settled.nextSymbol ?? null,
    nextEligibleAt: closed.nextEligibleAt || null,
  };
}

/**
 * Write one kind. Extra fields are dropped. cycleId and playbookId are always stamped.
 *
 * @param {string} kind
 * @param {object} [fields]
 * @param {{ cycleId?: string, playbookId?: string }} [stamp]
 */
export function auditEvent(kind, fields = {}, stamp = {}) {
  return appendAgentAuditLog({
    kind,
    cycleId: stamp.cycleId,
    playbookId: stamp.playbookId,
    ...pickAuditFields(kind, fields),
  });
}

/**
 * @param {{ cycleId?: string, playbookId?: string }} stamp
 */
export function createCycleAudit(stamp) {
  return (entry = {}) => {
    try {
      const { kind, ...fields } = entry;
      return auditEvent(kind || "cycle", fields, stamp);
    } catch {
      return null;
    }
  };
}
