import { ibkrError } from "../shared/ibkrError.js";
import { classifyIbkrOrderReply } from "../safety/orderReplyClassifier.js";

const DEFAULT_MAX_REPLIES = 3;

/** IBKR answered with a `[{ id, message, messageIds }]` prompt instead of an order id. */
function isPendingReply(current) {
  return Array.isArray(current) && current.length > 0 && current[0]?.id && !current[0]?.order_id;
}

/**
 * Evaluates IBKR precautionary `/iserver/reply/{id}` prompts inside the SAME exclusive
 * mutex lock as `POST /orders` so no other request interleaves (interleaving cancels the order
 * with HTTP 503 per IBKR docs). Refuses any dangerous or unrecognized warning without force.
 *
 * @param {{
 *   pacedStep: Function,
 *   executeRawHttp: Function,
 *   initialResponse: unknown,
 *   logContext: { accountId: string, tradingMode: string },
 *   autoConfirmOrderWarnings: boolean,
 *   priceValidatedByBuydy?: boolean,
 *   limitMatchesLiveQuote?: boolean,
 *   maxReplies?: number,
 *   logger: { business: Function },
 * }} params
 */
export async function confirmOrderRepliesExclusive({
  pacedStep,
  executeRawHttp,
  initialResponse,
  logContext,
  autoConfirmOrderWarnings,
  priceValidatedByBuydy = false,
  limitMatchesLiveQuote = false,
  maxReplies = DEFAULT_MAX_REPLIES,
  logger,
}) {
  let current = initialResponse;
  let depth = 0;

  while (depth < maxReplies && isPendingReply(current)) {
    const replyItem = current[0];
    const verdict = classifyIbkrOrderReply(replyItem, {
      autoConfirmOrderWarnings,
      priceValidatedByBuydy,
      limitMatchesLiveQuote,
    });
    const verdictLog = {
      ...logContext,
      replyId: replyItem.id,
      reasonCode: verdict.reasonCode,
      messageIds: verdict.messageIds,
      messages: verdict.messages,
    };

    if (!verdict.confirmAllowed) {
      logger.business("[ibkr:safety] order-warning-refused", verdictLog);
      throw ibkrError(
        `IBKR order halted by precautionary warning (${verdict.reasonCode}): ${verdict.messages.join("; ") || replyItem.id}`,
        "IBKR_ORDER_WARNING_REFUSED",
        400,
        { warningVerdict: verdict }
      );
    }

    logger.business("[ibkr] confirming-safe-order-warning-reply", verdictLog);
    const replyPath = `/iserver/reply/${encodeURIComponent(replyItem.id)}`;
    current = await pacedStep(replyPath, "POST", () =>
      executeRawHttp(
        replyPath,
        { method: "POST", body: JSON.stringify({ confirmed: true }) },
        { isOrderAction: true }
      )
    );
    depth += 1;
  }

  return current;
}
