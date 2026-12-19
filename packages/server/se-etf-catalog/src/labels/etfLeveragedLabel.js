/**
 * Detect leveraged / inverse ETFs from category, name, index, and description.
 * Excludes "Ultra Short" / short-duration bond false positives.
 *
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesLeveragedOrInverse(ctx) {
  const category = String(ctx.etfCategory || "");
  if (/leveraged|trading/i.test(category)) {
    return true;
  }

  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) {
    return false;
  }

  const lower = text.toLowerCase();

  if (
    /ultra[-\s]?short|short[-\s]?term|short term|short municipal|short fixed|short government|short duration|short bond|short maturity|floating rate|ultra short duration/i.test(
      lower
    )
  ) {
    return false;
  }

  if (/leveraged|inverse|\bbear\b/.test(lower)) {
    return true;
  }

  if (
    /\b[23]-?x\b|\b[23]\s*x\b|2x\s+long|2x\s+short|3x\s+long|3x\s+short|target\s+2x|daily\s+target\s+2x|daily\s+2x/.test(
      lower
    )
  ) {
    return true;
  }

  if (
    /\bultra\b/.test(lower) &&
    /proshares|proshare|ultra\s+(s&p|nasdaq|qqq|dow|russell|bitcoin|btc|ethereum|eth|ether|solana|sol|sui|net|micro|small|mid|crude|oil|gold|silver|financ|tech|treasury|bond|real estate|health)/.test(
      lower
    )
  ) {
    return true;
  }

  if (
    /tradr\s+2x|defiance.*2x|volatility shares.*2x|graniteshares.*2x|axs.*2x|leverageshares|leveraged shares|daily (?:2x|inverse|leveraged)/.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}
