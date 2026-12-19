/**
 * Detect collateralized loan obligation (CLO) ETFs from name, index, and description.
 * Uses word-boundary matching so "CLO" does not match "cloud".
 *
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesCloEtf(ctx) {
  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) {
    return false;
  }

  return (
    /\bclo\b/i.test(text) ||
    /collateralized loan obligation/i.test(text) ||
    /collateralised loan obligation/i.test(text)
  );
}
