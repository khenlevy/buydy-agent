import { resolvePositionQuantity, resolvePositionSymbol } from "../decisions/portfolioManager.js";
import { symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { BROKER_HALT_REASONS } from "./loopConstants.js";
import { errorText } from "./loopHelpers.js";

const STOP = true;

function heldPositionSymbol(pos) {
  if (resolvePositionQuantity(pos) <= 0) return null;
  return resolvePositionSymbol(pos) || null;
}

/** Fill in the audit reason and thesis a sell check left empty. */
function withSellDefaults(sellResult, sym) {
  if (!sellResult.reason) {
    sellResult.reason = sellResult.action === "SELL" ? "thesis_broken" : "thesis_intact";
  }
  if (!sellResult.thesis) {
    sellResult.thesis = `${sellResult.action || "HOLD"} ${sym}: ${sellResult.reason}.`;
  }
  return sellResult;
}

/** One holding's sell check. Returns STOP when the broker must not be called again this pass. */
async function checkOneHolding(run, pos, sym, heldSymbols, now) {
  const { opts, market } = run;
  try {
    const sellResult = await opts.checkOpenMarketHolding(pos, now);
    if (sellResult?.placed === true) {
      heldSymbols.delete(sym);
    }
    if (sellResult) {
      await opts.onOpenMarketSell?.(withSellDefaults(sellResult, sym));
    }
    if (BROKER_HALT_REASONS.has(sellResult?.reason)) {
      market.brokerHaltedThisPass = true;
      return STOP;
    }
  } catch (error) {
    market.brokerHaltedThisPass = true;
    await opts.onOpenMarketSell?.({
      symbol: sym,
      action: "HOLD",
      placed: false,
      reason: "sell_check_failed",
      error: errorText(error),
    });
    return STOP;
  }
  return !STOP;
}

/**
 * Positions the agent may sell. `opts.managedSymbols({ heldSymbols })` returns the agent's own symbols,
 * `null` when every position is in scope (paper ledger), or throws when ownership is
 * unknown, in which case no position is sold this step (fail closed).
 */
export async function loadManagedScope(run, heldSymbols) {
  const { opts } = run;
  if (typeof opts.managedSymbols !== "function") return { all: true };
  try {
    const managed = await opts.managedSymbols({
      heldSymbols: [...(heldSymbols || [])],
    });
    if (managed == null) return { all: true };
    return {
      all: false,
      symbols: new Set([...managed].map((s) => String(s).toUpperCase())),
    };
  } catch (error) {
    return { unknown: true, error: errorText(error) };
  }
}

/** Report a skipped holding once per run (not a sell, not a broker halt). */
async function reportSkippedHolding(run, sym, reason, error) {
  const { opts, market } = run;
  market.checkedOpenHoldings.add(sym);
  await opts.onOpenMarketSell?.({
    symbol: sym,
    action: "IGNORE",
    placed: false,
    reason,
    reasons: [reason],
    thesis:
      reason === "external_position"
        ? `IGNORE ${sym}: not opened by the agent (no agent thesis); never sold by code.`
        : `IGNORE ${sym}: position ownership could not be read; no sell this step.`,
    ...(error ? { error } : {}),
  });
}

/** Each held name on an open venue is checked once per run for a broken thesis. */
async function checkOpenHoldings(run, positions, heldSymbols, now) {
  const { opts, market } = run;
  const scope = await loadManagedScope(run, heldSymbols);
  for (const pos of positions) {
    const sym = heldPositionSymbol(pos);
    if (!sym || market.checkedOpenHoldings.has(sym)) continue;
    if (scope.unknown) {
      await reportSkippedHolding(run, sym, "ownership_unknown", scope.error);
      continue;
    }
    if (!scope.all && !scope.symbols.has(sym)) {
      await reportSkippedHolding(run, sym, "external_position");
      continue;
    }
    const session = symbolExchangeSession(sym, now, {
      alwaysOpen: opts.alwaysOpenBroker === true,
    });
    if (!opts.alwaysOpenBroker && (!session.known || session.isOpen !== true)) continue;
    market.checkedOpenHoldings.add(sym);
    if (await checkOneHolding(run, pos, sym, heldSymbols, now)) return STOP;
  }
  return !STOP;
}

/**
 * Re-read broker positions into `heldSymbols`, then run the open-market sell checks.
 * Returns true (stop settling) when positions could not be read or the broker halted.
 */
export async function refreshHoldingsAndSell(run, heldSymbols, now) {
  const { opts, market } = run;
  let positions = [];
  try {
    const loaded = await opts.readPositions();
    if (Array.isArray(loaded)) {
      positions = loaded;
      market.positions = loaded;
      heldSymbols.clear();
      for (const pos of positions) {
        const sym = heldPositionSymbol(pos);
        if (sym) heldSymbols.add(sym);
      }
    }
  } catch {
    // Positions unknown: no buy or sell may run on a stale book this step.
    market.brokerHaltedThisPass = true;
    return STOP;
  }
  if (typeof opts.checkOpenMarketHolding !== "function") return !STOP;
  return checkOpenHoldings(run, positions, heldSymbols, now);
}

/** Working BUY orders from the broker. A failed read keeps the prior working symbols. */
export async function readWorkingBuySymbols(run) {
  const workingSymbols = new Set(run.pass.workingSymbols);
  if (typeof run.opts.readWorkingOrders !== "function") return workingSymbols;
  try {
    const loadedOrders = await run.opts.readWorkingOrders();
    if (Array.isArray(loadedOrders)) {
      workingSymbols.clear();
      for (const ord of loadedOrders) {
        if (String(ord?.side || "").toUpperCase() !== "BUY") continue;
        const sym = resolvePositionSymbol(ord);
        if (sym) workingSymbols.add(sym);
      }
    }
  } catch {
    /* keep prior workingSymbols */
  }
  return workingSymbols;
}
