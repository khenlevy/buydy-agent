import { renderStatusPill } from "@buydy/cl-status-pill";
import { exchangeLabel, symbolExchangeSession } from "@buydy/se-agent";
import { clip } from "./traceFormat.js";
import { investigatingSymbol } from "./traceRecords.js";

const LIMIT_NAMES = {
  quota_tokens_exceeded: "Hit the text limit",
  quota_tool_calls_exceeded: "Hit the tool-call limit",
  max_iterations: "Hit the step limit",
};

/** Banner name for a pass that stopped on a quota, else "". */
export function limitName(status) {
  return LIMIT_NAMES[status] || "";
}

const PASS_FINISHED = {
  label: "Pass finished",
  tone: "good",
  detail: "The pass ended on its own. The next one starts after a short pause.",
};

const FINISHED_RUN = {
  stop: PASS_FINISHED,
  done: PASS_FINISHED,
  research_deferred: {
    label: "Left unfinished",
    tone: "wait",
    detail: "The company was not closed. It stays on the list until it is read again.",
  },
  repeated_evidence: {
    label: "Already saved",
    tone: "wait",
    detail: "It asked again for a read it already had, so this pass stopped.",
  },
  max_iterations: {
    label: "Step limit",
    tone: "wait",
    detail: "It used every step in the pass before the company was closed.",
  },
  quota_tokens_exceeded: {
    label: "Text limit",
    tone: "wait",
    detail: "The pass wrote as much as it is allowed, then stopped.",
  },
  quota_tool_calls_exceeded: {
    label: "Tool limit",
    tone: "wait",
    detail: "The pass made as many Buydy calls as it is allowed, then stopped.",
  },
  data_path_down: {
    label: "Buydy unreachable",
    tone: "bad",
    detail: "The data tunnel was down, so the pass stopped. No order was sent.",
  },
  bad_tool_call: {
    label: "Bad tool call",
    tone: "wait",
    detail: "The model named a tool that could not be run, so the pass stopped.",
  },
  failed: {
    label: "Failed",
    tone: "bad",
    detail: "The pass stopped on an error.",
  },
  stopped: {
    label: "Interrupted",
    tone: "quiet",
    detail: "This pass was still open when a newer one started, or the trader was reloaded.",
  },
};

const ORDER_CHECK = (reading) => ({
  label: "Checking an order",
  tone: "on",
  detail: `It is checking whether a paper order is allowed.${reading}`,
});

const SCREEN_STATE = () => ({
  label: "Fetching a screen",
  tone: "on",
  detail: "It asked Buydy for companies. No company is open yet.",
});

/** Live label for the newest tool of an open pass. `reading` is " It is on X." or "". */
const LIVE_TOOL_STATES = {
  screen_stocks_heatmap: SCREEN_STATE,
  screen_etf_heatmap: SCREEN_STATE,
  screen_etfs: SCREEN_STATE,
  get_company_deep_dive: (reading) => ({
    label: "Reading a company",
    tone: "on",
    detail: `It is reading the stored numbers for one company.${reading}`,
  }),
  get_company_disclosures: (reading) => ({
    label: "Reading a filing",
    tone: "on",
    detail: `It is checking the latest filing.${reading}`,
  }),
  close_research_case: (reading) => ({
    label: "Closing the case",
    tone: "on",
    detail: `It is finishing the company it was reading.${reading}`,
  }),
  get_exchange_session: (reading) => ({
    label: "Checking the market",
    tone: "on",
    detail: `It is checking whether that exchange is open.${reading}`,
  }),
  assess_trade_decision: ORDER_CHECK,
  preview_limit_order: ORDER_CHECK,
  place_limit_order: ORDER_CHECK,
  calculate_trade_sizing_and_risk: ORDER_CHECK,
};

function placeLines(symbol) {
  if (!symbol) return [];
  let session = null;
  try {
    session = symbolExchangeSession(symbol);
  } catch {
    return [];
  }
  const place = exchangeLabel(session.exchange || "");
  const where = [place.exchange, place.region, place.continent].filter(Boolean).join(" · ");
  const market = place.region || place.exchange || "This market";
  const sessionLine = !session.known
    ? "This symbol's exchange is not in the session catalog. Reading is preparation and analysis."
    : session.isOpen
      ? `${market} is open. Reading is still preparation and analysis, not an order.`
      : `${market} is closed. Reading is preparation and analysis. It does not mean the exchange is open.`;
  return [where, sessionLine].filter(Boolean);
}

function liveRun(card) {
  const events = card?.events || [];
  const last = events[events.length - 1] || {};
  const symbol = investigatingSymbol(card);
  const name = last.name || last.tool || "";
  const reading = symbol ? ` It is on ${symbol}.` : "";
  const thinking = last.kind === "llm" && last.phase === "start";
  if (last.kind === "llm" && last.phase === "error") {
    return {
      label: "Model error",
      tone: "bad",
      detail: "The model call failed. The pass may still retry.",
    };
  }
  if (symbol) {
    const writing = thinking
      ? `The model is writing the next step on ${symbol}.`
      : `Preparing and analyzing ${symbol}.`;
    return {
      label: `Reading ${symbol}`,
      tone: "on",
      lines: [writing, ...placeLines(symbol)],
    };
  }
  if (thinking) {
    return {
      label: "Thinking",
      tone: "on",
      detail: "The model is writing the next step. No company is open yet.",
    };
  }
  const toolState = Object.hasOwn(LIVE_TOOL_STATES, name) ? LIVE_TOOL_STATES[name] : null;
  if (toolState) return toolState(reading);
  return {
    label: "Working",
    tone: "on",
    detail: `A pass is in progress.${reading}`,
  };
}

/** @param {object|null|undefined} card newest pass card */
export function runIndicator(card) {
  if (!card) {
    return {
      label: "Idle",
      tone: "quiet",
      detail: "No pass is in this log yet.",
    };
  }
  if (card.status === "open") return liveRun(card);
  const known = Object.hasOwn(FINISHED_RUN, card.status) ? FINISHED_RUN[card.status] : null;
  if (known) {
    const extra = card.error ? ` ${clip(card.error, 160)}` : "";
    return { ...known, detail: `${known.detail}${extra}` };
  }
  const label = String(card.status || "Unknown").replace(/_/g, " ");
  return {
    label,
    tone: "quiet",
    detail: "This is how the last pass ended.",
  };
}

export function renderRunIndicator(card) {
  const state = runIndicator(card);
  return renderStatusPill(state);
}
