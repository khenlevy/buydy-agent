import { DEFAULT_VIEW_ID, finiteReading } from "@buydy/se-agent";

/** Upper-cased `buydySymbol` or `symbol` of a tool call's arguments, or "". */
export function callSymbol(args = {}) {
  return String(args.buydySymbol || args.symbol || "")
    .trim()
    .toUpperCase();
}

function succeeded(call) {
  return call.ok !== false;
}

function orderLegPayload(args) {
  return {
    side: args.side,
    quantity: args.quantity,
    limitPrice: args.limitPrice,
    stopLossPrice: args.stopLossPrice || null,
    takeProfitPrice: args.takeProfitPrice || null,
  };
}

/** Per-tool action extractors: each may push to actions, recommendations, and orders. */
const ACTION_EXTRACTORS = {
  preview_limit_order(args, symbol, out) {
    out.actions.push({
      type: "preview",
      symbol: symbol || null,
      oneLiner: args.thesis || "preview",
    });
    out.recommendations.push({
      buydySymbol: symbol || null,
      payload: { ...orderLegPayload(args), thesis: args.thesis || null, status: "previewed" },
    });
  },
  place_limit_order(args, symbol, out) {
    out.actions.push({ type: "place", symbol: symbol || null, oneLiner: args.thesis || "placed" });
    out.orders.push({
      buydySymbol: symbol || null,
      payload: { ...orderLegPayload(args), status: "submitted" },
    });
  },
  record_order_intent(args, symbol, out) {
    out.actions.push({
      type: args.type || "skip",
      symbol: symbol || null,
      oneLiner: args.oneLiner || "intent",
    });
  },
};

/**
 * Pull compact lastActions + journal payloads from tool traces (no raw dumps).
 *
 * @param {Array<{ name?: string, arguments?: object, ok?: boolean }>} toolCalls
 */
export function extractActionsFromToolCalls(toolCalls = []) {
  const out = { actions: [], recommendations: [], orders: [] };
  for (const call of toolCalls) {
    const extract = Object.hasOwn(ACTION_EXTRACTORS, call.name)
      ? ACTION_EXTRACTORS[call.name]
      : null;
    if (!extract || !succeeded(call)) continue;
    const args = call.arguments || {};
    extract(args, callSymbol(args), out);
  }
  return {
    actions: out.actions.slice(-5),
    recommendations: out.recommendations,
    orders: out.orders,
  };
}

function compactNotional(args = {}, fallback = null) {
  const qty = Number(args.quantity);
  const price = Number(args.limitPrice ?? args.price);
  if (Number.isFinite(qty) && qty > 0 && Number.isFinite(price) && price > 0) {
    return qty * price;
  }
  return fallback;
}

function assessDecision(call) {
  const reasons = Array.isArray(call.resultSummary?.reasons)
    ? call.resultSummary.reasons.filter((code) => typeof code === "string")
    : [];
  const ok = call.resultSummary?.ok !== false && succeeded(call);
  return {
    action: ok && reasons.length === 0 ? "preview" : "skip",
    reasonCodes: reasons,
    notionalUsd: compactNotional(call.arguments || {}, call.resultSummary?.notionalUsd ?? null),
  };
}

function previewDecision(call) {
  if (!succeeded(call)) return null;
  return {
    action: "preview",
    reasonCodes: [],
    notionalUsd: compactNotional(call.arguments || {}, call.resultSummary?.notionalUsd ?? null),
  };
}

function skipIntentDecision(call) {
  const args = call.arguments || {};
  if (!succeeded(call) || args.type !== "skip") return null;
  return {
    action: "skip",
    reasonCodes: [],
    notionalUsd: compactNotional(args, null),
    note: String(args.oneLiner || "").slice(0, 160) || null,
  };
}

const DECISION_EXTRACTORS = {
  assess_trade_decision: assessDecision,
  preview_limit_order: previewDecision,
  record_order_intent: skipIntentDecision,
};

/**
 * Compact decision rows from assess / preview / skip intent (no heatmap blobs).
 *
 * @param {Array<{ name?: string, arguments?: object, ok?: boolean, resultSummary?: object }>} toolCalls
 * @param {{ playbookId?: string, viewId?: string }} [extra]
 */
export function extractDecisionsFromToolCalls(toolCalls = [], extra = {}) {
  const playbookId = extra.playbookId || null;
  const viewId = extra.viewId || extra.nextViewId || DEFAULT_VIEW_ID;
  const decisions = [];
  for (const call of toolCalls) {
    const extract = Object.hasOwn(DECISION_EXTRACTORS, call.name)
      ? DECISION_EXTRACTORS[call.name]
      : null;
    const row = extract ? extract(call) : null;
    if (!row) continue;
    const args = call.arguments || {};
    const symbol = callSymbol(args) || null;
    const { action, reasonCodes, notionalUsd, ...rest } = row;
    decisions.push({
      buydySymbol: symbol,
      payload: {
        symbol,
        action,
        viewId,
        reasonCodes,
        playbookId,
        notionalUsd,
        dcfQuality: args.dcfQuality || null,
        upsidePct: finiteReading(args.upsidePct),
        ...rest,
      },
    });
  }
  return decisions;
}

/** Thesis rows the model wrote this pass (`upsert_trader_thesis`), as slate candidates. */
export function extractEvaluatedOpportunities(toolCalls = []) {
  const incoming = [];
  for (const call of toolCalls) {
    if (call.name !== "upsert_trader_thesis" || !succeeded(call)) continue;
    const args = call.arguments || {};
    incoming.push({
      symbol: args.buydySymbol || args.symbol,
      oneLiner: args.oneLiner,
      dcfQuality: args.dcfQuality,
      upsidePct: args.upsidePct,
      type: args.type,
      signs: args.signs,
      filing: args.filing,
      status: args.status,
    });
  }
  return incoming;
}
