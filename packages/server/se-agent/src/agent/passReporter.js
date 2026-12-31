export function reportResume(checkpoint) {
  if (!checkpoint || checkpoint.status !== "open") return "";
  return [
    "Resume this pass. Do not repeat the last saved tool.",
    checkpoint.lastTool || "",
    checkpoint.symbol || "",
    checkpoint.lastState || "",
    checkpoint.lastSummary || "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function reportRepeatedEvidence(endPass, closed) {
  const details = endPass?.details || {};
  const bits = ["Pass ended. The same saved evidence was requested again."];
  if (details.symbol) bits.push(`${details.symbol}.`);
  if (details.state) bits.push(`State ${details.state}.`);
  if (details.summary) bits.push(String(details.summary));
  if (closed?.status) bits.push(`${closed.status} ${closed.symbol}. ${closed.reason}.`);
  else bits.push("No case was closed.");
  return bits.join(" ");
}

export function reportStepLimit(closed) {
  if (closed?.symbol) {
    return `${closed.status} ${closed.symbol}. ${closed.reason}.`;
  }
  return "Step limit reached before a case was opened.";
}

/** A refused or reset local port names the dependency that is down (each is a loopback hop). */
const PORT_FAILURES = Object.freeze([
  [/:27017\b|mongo/i, "mongo_unreachable"],
  [/:3001\b/, "api_unreachable"],
  [/:5055\b|:5000\b/, "ibkr_gateway_unreachable"],
]);

export function classifyCycleFailure(message) {
  const text = String(message?.message || message || "");
  if (/XML syntax|tool call parsing/i.test(text)) return "bad_tool_xml";
  if (/ECONNREFUSED|ECONNRESET|EAI_AGAIN|socket hang up/i.test(text)) {
    const named = PORT_FAILURES.find(([re]) => re.test(text));
    if (named) return named[1];
  }
  if (/fetch failed|ECONNREFUSED|ECONNRESET|EAI_AGAIN|socket hang up/i.test(text)) {
    return "ollama_unreachable";
  }
  // Not retried in place: the next cycle checks the holdings' stops first.
  if (/^model_timeout\b/.test(text)) return "model_timeout";
  if (/aborted/i.test(text)) return "aborted";
  // Undici's exact message when the response body is cancelled mid-read (prod 2026-12-16).
  if (text === "terminated") return "connection_terminated";
  if (/27017|mongo|<monitor>/i.test(text) && /timed out|timeout/i.test(text))
    return "mongo_timeout";
  return null;
}

/**
 * The next symbol and the investigator after one pass.
 * A repeated-evidence pass does not copy the previous investigator back.
 *
 * @param {{ researchClose?: object, passEnd?: object, openCase?: object, error?: string }} [result]
 * @param {{ investigating?: string }} [previous]
 */
export function settlePass(result = {}, previous = {}) {
  const closed = result.researchClose;
  const end = result.passEnd;
  const failure = classifyCycleFailure(result.error);
  if (end?.reason === "REPEATED_EVIDENCE") {
    const nextSymbol = end.nextSymbol || closed?.nextSymbol || null;
    return { nextSymbol, investigating: nextSymbol || null, failure };
  }
  if (closed?.status && closed.status !== "OPEN") {
    const nextSymbol = closed.nextSymbol || null;
    return {
      nextSymbol,
      investigating: nextSymbol || closed.symbol || null,
      failure,
    };
  }
  if (result.openCase?.symbol) {
    return { nextSymbol: null, investigating: result.openCase.symbol, failure };
  }
  return {
    nextSymbol: null,
    investigating: previous?.investigating || null,
    failure,
  };
}
