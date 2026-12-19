// Mongo cooldown queries for research cases: the claim block and the symbol → eligible-at map.
import {
  BLOCKING_CLOSE_STATUSES,
  QUALIFIED_COOLDOWN_MS,
  qualifiedCooldownEnd,
} from "./cooldowns.js";

/** A blocking close of `symbol` whose cooldown ends after `now`. */
export function claimCooldownFilter(userId, symbol, now) {
  return {
    userId,
    symbol,
    status: { $in: BLOCKING_CLOSE_STATUSES },
    nextEligibleAt: { $gt: now.toISOString() },
  };
}

/** Blocking closes still in cooldown, plus QUALIFIED cases closed in the last six hours. */
export function cooldownMapFilter(userId, now) {
  const qualifiedSinceIso = new Date(now.getTime() - QUALIFIED_COOLDOWN_MS).toISOString();
  return {
    userId,
    $or: [
      {
        status: { $in: BLOCKING_CLOSE_STATUSES },
        nextEligibleAt: { $gt: now.toISOString() },
      },
      {
        status: "QUALIFIED",
        closedAt: { $gt: qualifiedSinceIso },
      },
    ],
  };
}

/** Symbol → nextEligibleAt, or closedAt plus six hours for a QUALIFIED row. */
export function cooldownMapFromRows(rows) {
  return new Map(
    rows.map((row) => [
      row.symbol,
      row.nextEligibleAt || qualifiedCooldownEnd(new Date(row.closedAt).getTime()),
    ])
  );
}
