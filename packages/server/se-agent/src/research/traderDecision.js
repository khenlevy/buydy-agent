import { normalizeNeedTopic } from "./catalogNeed.js";

export const TRADER_ACTIONS = Object.freeze([
  "CALL_TOOL",
  "CLOSE_QUALIFIED",
  "CLOSE_REJECTED",
  "CLOSE_DEFERRED",
]);

/** Wide walk with no open case — close defer/reject only apply on an open case or close step. */
export const TRADER_ACTIONS_NO_OPEN_CASE = Object.freeze(["CALL_TOOL", "CLOSE_QUALIFIED"]);

/** @type {typeof TRADER_TURN_SCHEMA} */
export const TRADER_TURN_SCHEMA_NO_OPEN_CASE = Object.freeze({
  type: "object",
  properties: {
    gate_verification: { type: "string", maxLength: 160 },
    filing_and_debt_risk: { type: "string", maxLength: 160 },
    duel_verdict: { type: "string", maxLength: 140 },
    action: { type: "string", enum: [...TRADER_ACTIONS_NO_OPEN_CASE] },
  },
  required: ["gate_verification", "filing_and_debt_risk", "duel_verdict", "action"],
});

const OUTCOME_BY_ACTION = Object.freeze({
  CLOSE_QUALIFIED: "QUALIFIED",
  CLOSE_REJECTED: "REJECTED",
  CLOSE_DEFERRED: "DEFERRED",
});

/** Research turn. A close step uses {@link CLOSE_TURN_SCHEMA} instead. */
export const TRADER_TURN_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    gate_verification: { type: "string", maxLength: 160 },
    filing_and_debt_risk: { type: "string", maxLength: 160 },
    duel_verdict: { type: "string", maxLength: 140 },
    action: { type: "string", enum: [...TRADER_ACTIONS] },
  },
  required: ["gate_verification", "filing_and_debt_risk", "duel_verdict", "action"],
});

const CLOSE_DECISIONS = Object.freeze(["CLOSE_QUALIFIED", "CLOSE_REJECTED", "CLOSE_DEFERRED"]);

/** Reason-first close. Property order is the reply order. */
export const CLOSE_TURN_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    catalystAndFilingCheck: { type: "string", maxLength: 160 },
    cashAndBalanceSheetCheck: { type: "string", maxLength: 160 },
    duelAndJournalCheck: { type: "string", maxLength: 140 },
    tradePlan: {
      type: "object",
      properties: {
        stopPrice: { type: "number" },
        targetPrice: { type: "number" },
        thesisTag: { type: "string" },
      },
      required: ["stopPrice", "targetPrice", "thesisTag"],
    },
    decision: { type: "string", enum: [...CLOSE_DECISIONS] },
    need: {
      type: "object",
      additionalProperties: false,
      required: ["fact"],
      properties: {
        fact: { type: "string", maxLength: 140 },
        topic: { type: "string", maxLength: 48 },
      },
    },
  },
  required: [
    "catalystAndFilingCheck",
    "cashAndBalanceSheetCheck",
    "duelAndJournalCheck",
    "decision",
  ],
});

/**
 * Schema for a trader turn. Chat does not pass one. Close uses the trade-plan schema.
 *
 * @param {boolean} traderMachine
 * @param {string} [step]
 */
export function traderResponseFormat(traderMachine, step) {
  if (!traderMachine) return undefined;
  if (step === "close") return CLOSE_TURN_SCHEMA;
  if (!step) return TRADER_TURN_SCHEMA_NO_OPEN_CASE;
  return TRADER_TURN_SCHEMA;
}

/**
 * Parse one trader JSON reply. Over-long fields and unknown actions fail closed.
 * CALL_TOOL is not a close.
 *
 * @param {string} text
 */
export function parseTraderDecision(text) {
  const raw = String(text || "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "not_json" };
  let obj;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return { ok: false, error: "not_json" };
  }
  if (typeof obj.decision === "string") return parseCloseDecision(obj);
  const summary = typeof obj.gate_verification === "string" ? obj.gate_verification.trim() : "";
  const risk = typeof obj.filing_and_debt_risk === "string" ? obj.filing_and_debt_risk.trim() : "";
  const duel = typeof obj.duel_verdict === "string" ? obj.duel_verdict.trim() : "";
  const action = obj.action;
  if (!summary || !risk || !duel) return { ok: false, error: "missing_field" };
  if (summary.length > 160 || risk.length > 160 || duel.length > 140) {
    return { ok: false, error: "too_long" };
  }
  if (!TRADER_ACTIONS.includes(action)) return { ok: false, error: "bad_action" };
  return {
    ok: true,
    action,
    outcome: OUTCOME_BY_ACTION[action] || null,
    reason: [summary, risk, duel].join(" ").trim(),
    summary,
    risk,
    duel,
  };
}

/**
 * What the loop does with one model reply.
 * A second invalid close is deferred. A qualified close cannot skip a mandatory tool.
 *
 * @param {{ step?: string, mandatory?: string|null, decision?: object, retries?: number }} input
 */
export function resolveTraderCloseTurn(input = {}) {
  const decision = input.decision || {};
  const retries = Number(input.retries) || 0;
  if (input.step === "close") {
    const rejected = decision.ok !== true || !decision.outcome;
    if (rejected) {
      if (retries < 1) return { action: "retry" };
      return {
        action: "defer",
        outcome: "DEFERRED",
        reason: "MODEL_INVALID_CLOSE_ACTION",
      };
    }
    return { action: "accept" };
  }
  if (decision.action === "CLOSE_QUALIFIED" && input.mandatory) {
    return { action: "ignore_qualified", mandatory: input.mandatory };
  }
  if (decision.ok === true && decision.outcome) return { action: "accept" };
  return { action: "continue" };
}

/**
 * A field still holding the prompt's "<...>" shape is not an answer. On 2026-12-15..17, 264 of
 * 703 closes copied the old worked example word for word, and 155 of them rejected a name that
 * cleared the buy bar. A copied shape is read as missing, so the close is retried, then deferred.
 */
const SHAPE_PLACEHOLDER = /^<[^>]*>$/;

function fieldText(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return SHAPE_PLACEHOLDER.test(text) ? "" : text;
}

/**
 * The model's stop and target, or null. They are a note: code computes the order's stop and
 * target from stored prices (clampTradePlan), so a close without them is still a valid close.
 * Refusing it used to turn a qualified name into MODEL_INVALID_CLOSE_ACTION (deferred).
 */
function parseTradePlan(raw) {
  const stopPrice = Number(raw?.stopPrice);
  const targetPrice = Number(raw?.targetPrice);
  const thesisTag = fieldText(raw?.thesisTag);
  if (!(stopPrice > 0) || !(targetPrice > 0) || !thesisTag) return null;
  if (!Number.isFinite(stopPrice) || !Number.isFinite(targetPrice)) return null;
  return { stopPrice, targetPrice, thesisTag };
}

function parseCloseDecision(obj) {
  const catalyst = fieldText(obj.catalystAndFilingCheck);
  const cash = fieldText(obj.cashAndBalanceSheetCheck);
  const duel = fieldText(obj.duelAndJournalCheck);
  const decision = obj.decision;
  if (!catalyst || !cash || !duel) return { ok: false, error: "missing_field" };
  if (catalyst.length > 160 || cash.length > 160 || duel.length > 140) {
    return { ok: false, error: "too_long" };
  }
  if (!CLOSE_DECISIONS.includes(decision)) return { ok: false, error: "bad_action" };
  const tradePlan = decision === "CLOSE_QUALIFIED" ? parseTradePlan(obj.tradePlan) : null;
  const need = decision === "CLOSE_QUALIFIED" ? null : parseNeed(obj.need);
  if (need?.error) return { ok: false, error: need.error };
  return {
    ok: true,
    action: decision,
    outcome: OUTCOME_BY_ACTION[decision] || null,
    reason: [catalyst, cash, duel].join(" ").trim(),
    summary: catalyst,
    risk: cash,
    duel,
    tradePlan,
    need: need?.value || null,
  };
}

function parseNeed(raw) {
  if (raw == null || typeof raw !== "object") return { value: null };
  const fact = fieldText(raw.fact);
  if (!fact) return { value: null };
  if (fact.length > 140) return { error: "too_long" };
  const topicRaw = fieldText(raw.topic);
  if (topicRaw.length > 48) return { error: "too_long" };
  return {
    value: {
      fact,
      topic: normalizeNeedTopic(topicRaw || fact),
    },
  };
}
