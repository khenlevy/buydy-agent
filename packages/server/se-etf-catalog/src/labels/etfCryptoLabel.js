/**
 * Detect crypto / blockchain ETFs from category, name, index, and description.
 *
 * @param {Record<string, unknown>} ctx from buildEtfMatchContext
 */
export function matchesCryptoOrBlockchain(ctx) {
  const category = String(ctx.etfCategory || "");
  if (/digital asset/i.test(category)) {
    return true;
  }

  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) {
    return false;
  }

  const lower = text.toLowerCase();

  return /\bbitcoin\b|\bbtc\b|\bethereum\b|\bether\b|\bsolana\b|\bcrypto|\bcryptocurrency|\bblockchain|\bweb3\b|\bdefi\b|\bdogecoin\b|\bdoge\b|\blitecoin\b|\bxrp\b|\bripple\b|\bsui\b|\bcardano\b|\bpolkadot\b|\bavalanche\b|\bbnb\b|\bbinance\b|\bbitwise\b|\bgalaxy crypto|\bcrypto economy|\bstaking etf|\bcoinbase\b|\bdigital asset|\baltcoin|\bmeme coin|\bmemecoin/.test(
    lower
  );
}

/** @param {Record<string, unknown>} ctx */
export function matchesBitcoinTheme(ctx) {
  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) return false;
  const lower = text.toLowerCase();
  return /\bbitcoin\b|\bbtc\b/.test(lower);
}

/** @param {Record<string, unknown>} ctx */
export function matchesEthereumTheme(ctx) {
  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) return false;
  const lower = text.toLowerCase();
  return /\bethereum\b|\bether\b/.test(lower);
}

/** @param {Record<string, unknown>} ctx */
export function matchesBlockchainTheme(ctx) {
  const text = [ctx.name, ctx.etfIndexName, ctx.etfDescription].filter(Boolean).join(" ");
  if (!text) return false;
  return /\bblockchain\b/i.test(text);
}
