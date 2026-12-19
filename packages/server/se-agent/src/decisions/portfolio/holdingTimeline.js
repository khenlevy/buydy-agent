import { finitePositive } from "../../shared/numbers.js";
import { round2 } from "../../shared/rounding.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Move a held stop up once the gain is large. The stop never moves down.
 * Missing ATR skips the trail and still allows the breakeven lock.
 *
 * @param {{ entryPrice?: number|null, lastPrice?: number|null, plannedStop?: number|null, atr14?: number|null }} input
 */
export function ratchetPlannedStop(input = {}) {
  const entry = finitePositive(input.entryPrice);
  const last = finitePositive(input.lastPrice);
  const stop = finitePositive(input.plannedStop);
  if (entry == null || last == null || stop == null) return { stop, moved: false };
  let next = stop;
  if (last >= entry * 1.2) next = Math.max(next, round2(entry * 1.02));
  const atr = finitePositive(input.atr14);
  if (last >= entry * 1.35 && atr != null) next = Math.max(next, round2(last - 2 * atr));
  if (!(next > stop)) return { stop, moved: false };
  return { stop: next, moved: true };
}

function resolveEntryAt(position, thesisPayload) {
  const raw =
    thesisPayload?.entryAt ?? position?.entryAt ?? position?.openedAt ?? position?.openAt ?? null;
  if (raw == null || raw === "") return null;
  const date = raw instanceof Date ? raw : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Calendar days between entry and evaluation time.
 *
 * @param {object} position
 * @param {object} thesisPayload
 * @param {Date} [at]
 */
export function holdingDaysHeld(position, thesisPayload, at = new Date()) {
  const entry = resolveEntryAt(position, thesisPayload);
  if (!entry) return null;
  const end = at instanceof Date ? at : new Date(at);
  if (Number.isNaN(end.getTime())) return null;
  return (end.getTime() - entry.getTime()) / DAY_MS;
}

/**
 * @param {number|null} referencePrice
 * @param {number|null} activeStop
 */
export function stopDistancePct(referencePrice, activeStop) {
  if (!(referencePrice > 0) || activeStop == null) return null;
  return round2(((referencePrice - activeStop) / referencePrice) * 100);
}
