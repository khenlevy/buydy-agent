import { fingerprint, symbolFromInput } from "../research/researchCase.js";
import { researchStep } from "../research/researchStep.js";
import {
  gateResearchTool,
  releaseClosedVenueForLiveMarket,
} from "../research/researchController.js";
import { differentScreen } from "./gateway/gatewayReceipts.js";
import {
  deepDiveOrderReceipt,
  fundCaseReceipt,
  isRepeatedCall,
  readinessReceipt,
  readOpenCase,
  repeatedCallVerdict,
  researchTarget,
  scanWhileResearchedReceipt,
  storedPeerReadingReceipt,
  wanderReceipt,
} from "./gateway/gatewayRules.js";

const CLOSED_CASE_STATES = ["DEFERRED", "REJECTED", "ERROR"];

/**
 * The receipt for a call that reached the research gate. A blocked closed name points at the
 * next fresh symbol. A shown result is remembered for this pass and reported as progress.
 */
async function gatedReceipt(call) {
  const { store, name, input, execute, now, pass, fp, symbol } = call;
  const gated = await gateResearchTool(store, {
    name,
    input,
    execute,
    now,
    pass,
  });
  if (gated.blocked && symbol && CLOSED_CASE_STATES.includes(gated.content?.state)) {
    const { next } = await researchTarget(store, pass, [symbol], now);
    gated.content.summary = next
      ? `${symbol} is ${gated.content.state}. Research ${next}.`
      : differentScreen(symbol, gated.content.state);
    if (!next) gated.content.nextTool = "screen_stocks_heatmap";
  }
  if (gated.blocked) {
    pass?.delivered?.add(fp);
    return { action: "RETURN_RECEIPT", ...gated, progress: null };
  }

  const shown = gated.cached === true || (gated.executed && !gated.error);
  if (shown) pass?.delivered?.add(fp);
  const content = gated.content || {};
  return {
    action: "RETURN_RECEIPT",
    ...gated,
    progress: shown
      ? {
          fingerprint: fp,
          tool: name,
          symbol: content.symbol || symbol,
          action: gated.cached ? "saved" : "fetched",
          state: content.state || null,
          summary: content.summary || null,
        }
      : null,
  };
}

/**
 * Accept or refuse one research call.
 * Rules run in order; the first refusal wins. Store reads keep their original order.
 * END_PASS is for the controller. It is not a tool result for the model.
 */
export async function handleToolCall({
  store,
  name,
  input,
  execute,
  now = new Date(),
  pass = null,
}) {
  await releaseClosedVenueForLiveMarket(store, now);
  const fp = fingerprint(name, input || {});
  const symbol = symbolFromInput(input);
  const readiness = readinessReceipt(pass, name);
  if (readiness) return readiness;
  const repeated = await isRepeatedCall(store, pass, fp);
  const early =
    (await scanWhileResearchedReceipt(store, name, input)) || (await wanderReceipt(store, name));
  if (early) return early;

  const openCase = await readOpenCase(store);
  const mandatoryStaleRefresh =
    openCase?.symbol &&
    symbol &&
    String(symbol).toUpperCase() === String(openCase.symbol).toUpperCase() &&
    name === "get_company_deep_dive" &&
    researchStep(openCase, now).mandatory === "stale_price";
  const ruled =
    (await deepDiveOrderReceipt({
      store,
      name,
      symbol,
      openCase,
      pass,
      now,
    })) ||
    fundCaseReceipt(openCase, name) ||
    (await storedPeerReadingReceipt(store, name, input));
  if (ruled) return ruled;
  if (repeated && !mandatoryStaleRefresh) {
    return repeatedCallVerdict({ store, name, symbol, pass, fp, now });
  }

  return gatedReceipt({ store, name, input, execute, now, pass, fp, symbol });
}
