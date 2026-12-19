// Research cooldown rules shared by the memory and Mongo stores.
import { isBlockingClose } from "../researchCase.js";

/** Statuses whose `nextEligibleAt` blocks a new claim (Mongo `$in` list). */
export const BLOCKING_CLOSE_STATUSES = ["DEFERRED", "REJECTED", "ERROR"];

/** A QUALIFIED case is not re-researched for six hours after it closed. */
export const QUALIFIED_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/** ISO time a QUALIFIED case closed at `closedMs` becomes eligible again. */
export function qualifiedCooldownEnd(closedMs) {
  return new Date(closedMs + QUALIFIED_COOLDOWN_MS).toISOString();
}

/** True while `nextEligibleAt` is still ahead of `now`. */
export function eligibleLater(nextEligibleAt, now) {
  return Boolean(nextEligibleAt) && new Date(nextEligibleAt).getTime() > now.getTime();
}

/** The latest case when it is a blocking close still in cooldown, else null. */
export function activeBlockingClose(row, now) {
  if (!row || !isBlockingClose(row.status) || !row.nextEligibleAt) return null;
  if (new Date(row.nextEligibleAt).getTime() <= now.getTime()) return null;
  return row;
}
