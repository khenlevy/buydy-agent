import { decisionFromCase, deferCase } from "../case/caseLifecycle.js";
import { hydrateCaseFromIndex } from "../indexHydration.js";

/** Upper-cased, non-blank symbols. The store keys symbols without trimming. */
export function upperList(items) {
  return (Array.isArray(items) ? items : [])
    .map((item) => String(item || "").toUpperCase())
    .filter(Boolean);
}

/** A cooldown map entry that is still in the future blocks the symbol. */
export function isCoolingDown(blocked, symbol, now) {
  const until = blocked?.get(symbol);
  return Boolean(until) && new Date(until).getTime() > now.getTime();
}

/**
 * The symbol is closed for research now: by the cooldown map when the store has one,
 * else by the store's own closed-case lookup.
 */
export async function isClosedForResearch(store, blocked, symbol, now) {
  if (blocked) return isCoolingDown(blocked, symbol, now);
  if (typeof store.closedSymbol === "function") {
    return Boolean(await store.closedSymbol(symbol, now));
  }
  return false;
}

export async function optionalCall(store, method, ...args) {
  if (typeof store?.[method] !== "function") return null;
  return store[method](...args);
}

export function unwrap(result) {
  if (result && Object.prototype.hasOwnProperty.call(result, "value")) return result.value;
  return result;
}

export async function persistClose(store, closed, marketOpen) {
  await store.closeCase(closed);
  const decision = await store.appendDecision(decisionFromCase(closed, marketOpen));
  return { closed, decision };
}

export function emptyRelease(open, now) {
  return deferCase(open, now, {
    reason: "Opened from the screen and never researched",
    cooldownMs: 0,
  });
}

export async function saveHydratedCase(store, caseDoc, indexDocs, now) {
  if (!caseDoc?.symbol) return caseDoc;
  const key = String(caseDoc.symbol).toUpperCase();
  const indexDoc = (Array.isArray(indexDocs) ? indexDocs : []).find(
    (row) => String(row?.symbol || "").toUpperCase() === key
  );
  if (!indexDoc) return caseDoc;
  const next = hydrateCaseFromIndex(caseDoc, indexDoc, now);
  if (next === caseDoc) return caseDoc;
  if (typeof store?.saveCase === "function") await store.saveCase(next);
  return next;
}

/** Run a best-effort board hook. A failure never blocks research. */
export async function bestEffortHook(hook, doc) {
  if (typeof hook !== "function") return;
  try {
    await hook(doc);
  } catch {
    /* board sync and eviction are best-effort; the case and the walk are already saved */
  }
}
