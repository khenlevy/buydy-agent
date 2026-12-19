const STEP_TOOL = Object.freeze({
  deep_dive: "get_company_deep_dive",
  filings: "get_company_disclosures",
  peer: "get_metric_peer_evidence",
});

const ORDER_TOOLS = new Set(["place_limit_order", "preview_limit_order"]);
const WITH_CLOSE = new Set(["filings", "peer"]);

/** No open research case — only bootstrap tools for the next research beat. */
const WIDE_WALK_REDIRECT_TOOLS = new Set(["screen_stocks_heatmap", "get_company_deep_dive"]);

const TOOL_OPERATION = Object.freeze({
  get_company_deep_dive: "deep_dive",
  get_company_disclosures: "filing_review",
  get_metric_peer_evidence: "peer_comparison",
});

/**
 * Tools the model may see for this research step.
 * A checklist step keeps only that tool. A close step keeps none.
 * Order tools stay off unless this is an explicit buy execution.
 *
 * @param {Array<{ name: string }>} tools
 * @param {{ step?: string, completedOperations?: string[], marketClosed?: boolean, ibkrReady?: boolean, haltActive?: boolean }} [state]
 */
export function maskToolsForStep(tools, state = {}) {
  const list = Array.isArray(tools) ? tools : [];
  const step = state.step || "";
  const required = STEP_TOOL[step] || "";
  const completed = new Set(state.completedOperations || []);
  const ordersBlocked =
    state.marketClosed === true ||
    state.ibkrReady === false ||
    state.haltActive === true ||
    step !== "buy";
  const allowed = list.filter((tool) => {
    const name = tool?.name;
    if (!name) return false;
    const operation = TOOL_OPERATION[name];
    if (operation && operation !== step && completed.has(operation)) return false;
    if (ordersBlocked && ORDER_TOOLS.has(name)) return false;
    return true;
  });
  if (state.newsShock === true && state.postSnapshotRead !== true) {
    return allowed.filter((tool) => tool.name === "get_company_disclosures");
  }
  if (step === "close") return [];
  if (required) {
    return allowed.filter(
      (tool) =>
        tool.name === required || (WITH_CLOSE.has(step) && tool.name === "close_research_case")
    );
  }
  if (step === "") {
    return allowed.filter((tool) => WIDE_WALK_REDIRECT_TOOLS.has(tool.name));
  }
  return allowed;
}
