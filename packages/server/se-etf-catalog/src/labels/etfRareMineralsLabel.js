/**
 * Rare-earth and strategic/rare-metals theme detection for ETF label tagging.
 *
 * Scans name, index, and description from buildEtfMatchContext — the same fields
 * EODHD populates on every new US ETF when fundamentals sync runs.
 *
 * Rare earth = REE / lanthanide-focused funds.
 * Rare metals = broader strategic metals, critical minerals, and critical materials.
 * Overlap is intentional (e.g. REMX matches both).
 */

/** @param {Record<string, unknown>} ctx */
function themeText(ctx) {
  return [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
}

/** @param {Record<string, unknown>} ctx */
export function matchesRareEarthEtf(ctx) {
  const text = themeText(ctx);
  if (!text) return false;

  return (
    /\brare[\s-]earths?\b/i.test(text) ||
    /\blanthanides?\b/i.test(text) ||
    /\bree[\s-]minerals?\b/i.test(text)
  );
}

/** @param {Record<string, unknown>} ctx */
export function matchesRareMetalsEtf(ctx) {
  const text = themeText(ctx);
  if (!text) return false;

  return (
    /\brare metals?\b/i.test(text) ||
    /\bstrategic metals?\b/i.test(text) ||
    /\bcritical minerals?\b/i.test(text) ||
    /\bcritical materials\b/i.test(text)
  );
}
