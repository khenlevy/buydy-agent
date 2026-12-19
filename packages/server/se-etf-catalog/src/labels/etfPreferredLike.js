/**
 * Preferred stock / preferred securities ETFs (hybrid income, not bond funds).
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesPreferredSecuritiesEtf(ctx) {
  const cat = String(ctx?.etfCategory || "").toLowerCase();
  if (cat.includes("preferred")) {
    return true;
  }

  const name = String(ctx?.name || ctx?.etfCompanyName || "").toLowerCase();
  if (/preferred\s+(stock|securities|shares)/i.test(name)) {
    return true;
  }
  if (/\bpreferred\b/i.test(name) && /\betf\b|\bfund\b|\btrust\b/i.test(name)) {
    return true;
  }

  const index = String(ctx?.etfIndexName || "").toLowerCase();
  if (/preferred/i.test(index)) {
    return true;
  }

  return false;
}
