const MAX_TICK_DIGITS = 8;
const MIN_FRACTIONAL_TICK_DIGITS = 2;

/** Decimal places implied by a tick increment (0 for whole ticks, 2..8 otherwise). */
function digitsForIncrement(increment) {
  return increment >= 1
    ? 0
    : Math.min(
        MAX_TICK_DIGITS,
        Math.max(MIN_FRACTIONAL_TICK_DIGITS, Math.ceil(-Math.log10(increment)))
      );
}

/** Highest ladder tier whose `lowerEdge` is at or below `price`. */
function pickLadderTier(price, ladder) {
  let chosen = null;
  for (const tier of ladder) {
    const edge = Number(tier?.lowerEdge);
    const inc = Number(tier?.increment);
    if (!Number.isFinite(edge) || !Number.isFinite(inc) || inc <= 0) continue;
    if (price >= edge && (!chosen || edge >= chosen.edge)) {
      chosen = { edge, increment: inc };
    }
  }
  return chosen;
}

export function resolveTickForPrice(price, rules = {}) {
  const p = Number(price);
  const ladder = Array.isArray(rules?.incrementRules) ? rules.incrementRules : [];
  if (Number.isFinite(p) && p > 0 && ladder.length > 0) {
    const chosen = pickLadderTier(p, ladder);
    if (chosen) {
      return {
        increment: chosen.increment,
        digits: digitsForIncrement(chosen.increment),
      };
    }
  }
  const baseInc = Number(rules?.increment);
  const digits = Number.isInteger(rules?.incrementDigits) ? rules.incrementDigits : null;
  return {
    increment: Number.isFinite(baseInc) && baseInc > 0 ? baseInc : null,
    digits,
  };
}

function snapToTick(price, tick) {
  return Math.max(tick, Math.round(price / tick) * tick);
}

export function roundToIbkrTick(price, incrementOrRules, incrementDigits = null) {
  const p = Number(price);
  if (!Number.isFinite(p) || p <= 0) return null;
  const hasRules = Boolean(incrementOrRules && typeof incrementOrRules === "object");
  let tick = null;
  let resolvedDigits = incrementDigits;
  if (hasRules) {
    const resolved = resolveTickForPrice(p, incrementOrRules);
    tick = resolved.increment;
    if (resolvedDigits == null) resolvedDigits = resolved.digits;
  } else {
    tick = Number(incrementOrRules);
  }
  if (!Number.isFinite(tick) || tick <= 0) {
    return Math.round(p * 100) / 100;
  }
  const raw = snapToTick(p, tick);
  // Re-check if rounding crossed an upper tier boundary (e.g. 49990 -> 50000 where tick jumps from 50 to 100)
  if (hasRules) {
    const afterTier = resolveTickForPrice(raw, incrementOrRules);
    if (afterTier.increment && afterTier.increment !== tick) {
      const raw2 = snapToTick(raw, afterTier.increment);
      return Number(raw2.toFixed(afterTier.digits ?? 0));
    }
  }
  const digits =
    Number.isInteger(resolvedDigits) && resolvedDigits >= 0 && resolvedDigits <= MAX_TICK_DIGITS
      ? resolvedDigits
      : digitsForIncrement(tick);
  return Number(raw.toFixed(digits));
}
