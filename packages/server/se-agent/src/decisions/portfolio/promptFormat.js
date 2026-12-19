import { finitePositive, finiteReading } from "../../shared/numbers.js";
import { resolvePositionQuantity, resolvePositionSymbol } from "./positionReadings.js";
import { fmtNum } from "./promptNumbers.js";

function heldPositionLine(p) {
  const sym = resolvePositionSymbol(p);
  const qty = resolvePositionQuantity(p);
  const avg = finitePositive(p.avgCost ?? p.avgCostPrice ?? p.avgPrice ?? p.avg);
  const uPnl = finiteReading(p.uPnl ?? p.unrealizedPnl);
  const avgText = avg != null ? `@${fmtNum(avg)}` : "";
  const pnlText = uPnl != null ? ` (uPnL ${uPnl >= 0 ? "+" : ""}${fmtNum(uPnl)})` : "";
  return `${sym} ${qty}${avgText}${pnlText}`;
}

function slotsText(budget) {
  return budget.positionSlotsRemaining != null
    ? `${budget.positionCount}/${budget.maxOpenPositions} open (${budget.positionSlotsRemaining} left)`
    : `${budget.positionCount} open`;
}

function buyStatusText(budget) {
  return budget.canOpenNewPosition
    ? `Next BUY fills the next open-market tranche at $${fmtNum(budget.nextTradeCapUsd)} (${fmtNum(budget.tranchePct)}% of equity; hard ceiling $${fmtNum(budget.hardTradeCeilingUsd)}) until deployed reaches ${fmtNum(budget.maxDeployedPct)}%. Scan the open exchange that closes soonest, then the next closest close. The continuous walk is the wide net. A market about to open uses its strict top-5 preset only, then the wide walk resumes.`
    : `New BUYs paused (${budget.blockReason}); review/sell held positions still active`;
}

/**
 * Compact one-line budget and position summary for LLM working context.
 *
 * @param {ReturnType<typeof import("./portfolioBudget.js").computePortfolioBudget>} budget
 * @param {Array<object>} [positions]
 */
export function formatPortfolioBudgetForPrompt(budget, positions = []) {
  if (!budget || budget.equityUsd == null) return "";
  // Filter reads `qty` before `quantity`, unlike resolvePositionQuantity; kept as-is.
  const held = (Array.isArray(positions) ? positions : [])
    .filter((p) => (finitePositive(p.qty ?? p.quantity) || 0) > 0)
    .map(heldPositionLine);
  return [
    `PORTFOLIO & BUDGET: Equity $${fmtNum(budget.equityUsd)} · Cash $${fmtNum(budget.cashUsd)} · Deployed $${fmtNum(budget.deployedUsd)} (${fmtNum(budget.deployedPct)}%) · Cash floor ${budget.reservedCashPct}% ($${fmtNum(budget.reservedCashUsd)}) is the minimum cash, not a quota to invest · Deploy target ${fmtNum(budget.maxDeployedPct)}% · Remaining deployable $${fmtNum(budget.remainingDeployableUsd)} · Slots ${slotsText(budget)}. ${buyStatusText(budget)}.`,
    held.length ? `HELD POSITIONS: ${held.join("; ")}.` : "HELD POSITIONS: none.",
  ].join(" ");
}

/**
 * One line for a prepared opening-market preset. Empty when nothing is cached.
 *
 * @param {Array<{ exchange: string, symbols?: string[], opensAt?: string|Date }>} entries
 */
export function formatPreopenPriorityForPrompt(entries) {
  const lines = (Array.isArray(entries) ? entries : [])
    .map((entry) => {
      const exchange = String(entry?.exchange || "").trim();
      const symbols = (entry?.symbols || []).filter(Boolean);
      if (!exchange || !symbols.length) return "";
      return `${exchange}: ${symbols.join(", ")}`;
    })
    .filter(Boolean);
  if (!lines.length) return "";
  return `PRE-OPEN PRESET (strict, top performers only): ${lines.join(" | ")}. Use this list when that market opens. Do not rescreen the whole market. The wide walk continues after this pass.`;
}
