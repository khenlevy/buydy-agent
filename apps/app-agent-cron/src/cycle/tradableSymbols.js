import { symbolExchange } from "@buydy/se-agent";
import { BUYDY_TO_IBKR_EXCHANGE_MAP } from "@buydy/se-ibkr";

/**
 * Which symbols the broker can trade. IBKR buys need a mapped exchange (`findBuyContract` refuses
 * the rest as unmapped), so Buenos Aires, Bangkok, Athens or Kuala Lumpur names are never bought.
 * Another broker has no such list: undefined, and nothing is held back.
 *
 * @param {string} brokerKind `ibkr-live`, `ibkr-paper`, `paper-local`, ...
 * @returns {((symbol: string) => boolean)|undefined}
 */
export function tradableSymbolCheck(brokerKind) {
  if (!String(brokerKind || "").startsWith("ibkr-")) return undefined;
  return (symbol) => {
    const exchange = symbolExchange(symbol);
    return !exchange || Object.hasOwn(BUYDY_TO_IBKR_EXCHANGE_MAP, exchange);
  };
}
