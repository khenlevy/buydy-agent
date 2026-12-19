import { TOOL_LABELS, clock, esc } from "./traceFormat.js";

const TOOL_HINTS = {
  get_company_deep_dive: "Reads the stored numbers for this one name.",
  get_company_disclosures: "Reads the latest filings for this name.",
  get_metric_peer_evidence: "Compares one metric with similar companies.",
  screen_stocks_heatmap: "Looks for stocks that match a screen.",
  screen_etf_heatmap: "Looks for ETFs that match a screen.",
  screen_etfs: "Looks for ETFs that match a screen.",
  close_research_case: "Closes this name: passed, no, or not now.",
  ask_buydy_interface: "Asks which Buydy screen can answer a question.",
  get_broker_account_and_positions: "Reads cash and the shares already held.",
  get_exchange_session: "Checks whether this market is open.",
  get_metric_and_view_catalog: "Lists the metrics the agent can use.",
  get_trader_memory: "Reads what the agent already saved.",
  search_stocks_and_universe: "Finds a symbol by name.",
  record_order_intent: "Records a skip. No order is sent.",
  assess_trade_decision: "Checks whether a buy is allowed.",
  preview_limit_order: "Shows the order before it is sent.",
  place_limit_order: "Sends the order.",
};

function lastEvent(events) {
  return events.length ? events[events.length - 1] : null;
}

function toolIsLive(events, index) {
  return index === events.length - 1;
}

function toolHint(name) {
  return TOOL_HINTS[name] || "A tool call for this step.";
}

function toolMark(rec) {
  const args = rec.arguments || {};
  const label = TOOL_LABELS[rec.name] || rec.name || "tool";
  const who = args.buydySymbol || args.symbol || "";
  return who ? `${label} · ${who}` : label;
}

const OUTCOMES = {
  CLOSE_QUALIFIED: { label: "Passed", tone: "good" },
  CLOSE_REJECTED: { label: "No", tone: "bad" },
  CLOSE_DEFERRED: { label: "Not now", tone: "wait" },
  CALL_TOOL: { label: "Look up", tone: "tool" },
};

const OUTCOME_REFERENCE =
  "Passed is green: the case is closed because this name passed. No is peach: the case is closed because this name did not pass. Not now is amber: the case is closed for now. Look up is blue: the case stays open and a tool is called.";

const TONE_WORD = [
  ["good", /\b(?:CLOSE_QUALIFIED|QUALIFIED|PASS|HIGH|BUY)\b/],
  ["bad", /\b(?:CLOSE_REJECTED|REJECTED|FAIL|INVALID|SELL)\b/],
  ["wait", /\b(?:CLOSE_DEFERRED|DEFERRED|UNREADABLE)\b/],
  ["tool", /\bCALL_TOOL\b/],
];

function keyLabel(key) {
  return String(key)
    .replace(/_/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

const HINTS = {
  thinking:
    "Notes the model writes before this one answer. One prompt, one reply. Not the whole conversation. The answer is underneath.",
  gate_verification: "Is the market open, and did the buy rules pass, for this one name.",
  filing_and_debt_risk: "Could the filings be read, and is the debt a problem.",
  duel_verdict:
    "How this name ranks against similar companies, and whether a recent loss blocks a buy.",
  action: "This step only. A later box on the same name is a different step.",
  catalystAndFilingCheck: "A new filing that could change the story after the numbers were saved.",
  cashAndBalanceSheetCheck: "Cash and debt. Strong enough to buy, or not.",
  duelAndJournalCheck:
    "Did it beat similar companies, and was it sold at a loss in the last 30 days.",
  decision: "This step only. A later box on the same name is a different step.",
  tradePlan: "The buy for this step: stop, target, and the short reason.",
  need: "A fact this reply is still missing.",
};

function attr(value) {
  return esc(value).replace(/"/g, "&quot;");
}

function hint(key, text) {
  const line = text || HINTS[key] || "One line from this reply.";
  const safe = attr(line);
  return `<button type="button" class="hint" aria-label="${safe}" data-hint="${safe}">i</button>`;
}

function buyPlanBits(plan) {
  if (!plan || typeof plan !== "object") return [];
  const bits = [];
  if (plan.stopPrice != null && plan.stopPrice !== "") bits.push(["Stop", plan.stopPrice]);
  if (plan.targetPrice != null && plan.targetPrice !== "") bits.push(["Target", plan.targetPrice]);
  if (plan.thesisTag) bits.push(["Reason", plan.thesisTag]);
  return bits;
}

function buyPlanHtml(plan) {
  return buyPlanBits(plan)
    .map(
      ([label, value]) =>
        `<div class="plan"><dt>${esc(label)}</dt><dd>${esc(String(value))}</dd></div>`
    )
    .join("");
}

function stageHint(code, parsed) {
  const plan = buyPlanBits(parsed?.tradePlan)
    .map(([label, value]) => `${label} ${value}`)
    .join(", ");
  const buy = plan ? `Buy plan on this step: ${plan}.` : "No buy plan on this step.";
  const lines = {
    CLOSE_QUALIFIED: `This step closes the case as passed. Green means passed. ${buy}`,
    CLOSE_REJECTED: `This step closes the case as no. Peach means it did not pass. ${buy}`,
    CLOSE_DEFERRED: `This step closes the case for now. Amber means look again later. ${buy}`,
    CALL_TOOL: "This step stays open. Blue means look one thing up. No buy plan yet.",
  };
  return lines[code] || OUTCOME_REFERENCE;
}

function outcomeHtml(value) {
  const key = String(value || "")
    .trim()
    .toUpperCase();
  const outcome = OUTCOMES[key];
  if (!outcome) return paint(String(value ?? ""));
  return `<span class="tok-${outcome.tone}">${esc(outcome.label)}</span>`;
}

function toneOf(value) {
  const text = String(value || "").toUpperCase();
  for (const [tone, pattern] of TONE_WORD) {
    if (pattern.test(text)) return tone;
  }
  return "";
}

/** Escape, then mark symbols and gate words with the page's existing tones. */
function paint(text) {
  return esc(text)
    .replace(
      /\b[A-Z0-9][A-Z0-9.-]{0,14}\.[A-Z]{1,5}\b/g,
      (symbol) => `<span class="tok-sym">${symbol}</span>`
    )
    .replace(
      /\b(?:CLOSE_QUALIFIED|CLOSE_REJECTED|CLOSE_DEFERRED|CALL_TOOL|QUALIFIED|REJECTED|DEFERRED|UNREADABLE|INVALID|HIGH|FAIL|PASS|BUY|SELL)\b/g,
      (word) => `<span class="tok-${toneOf(word)}">${word}</span>`
    );
}

function saidHtml(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const rows = Object.entries(parsed)
          .map(([key, value]) => {
            const code = String(value || "")
              .trim()
              .toUpperCase();
            const verdict = key === "decision" || key === "action" ? toneOf(value) : "";
            const tip =
              key === "decision" || key === "action" ? stageHint(code, parsed) : undefined;
            let body;
            if (key === "tradePlan")
              body = buyPlanHtml(value) || paint("No buy plan on this step.");
            else if (verdict) {
              const missing =
                code === "CLOSE_QUALIFIED" && !buyPlanBits(parsed.tradePlan).length
                  ? `<span class="plan-miss">No buy plan on this step.</span>`
                  : "";
              body = `${outcomeHtml(value)}${missing}`;
            } else {
              body = paint(
                value != null && typeof value === "object"
                  ? JSON.stringify(value)
                  : String(value ?? "")
              );
            }
            const title = key === "tradePlan" ? "Buy plan" : keyLabel(key);
            return `<div class="${verdict ? `verdict ${verdict}` : ""}"><dt>${esc(title)}${hint(key, tip)}</dt><dd>${body}</dd></div>`;
          })
          .join("");
        return `<dl class="said">${rows}</dl>`;
      }
    } catch {
      /* prose that happens to start with a brace */
    }
  }
  return `<pre class="reply">${paint(text)}</pre>`;
}

function spentWords(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const total = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function spentMs(start, end) {
  const from = new Date(start?.timestamp).getTime();
  const to = new Date(end?.timestamp).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return to - from;
}

function spentHtml(ms) {
  const words = spentWords(ms);
  return words ? `<span class="spent">${esc(words)}</span>` : "";
}

function stampOf(rec) {
  const date = new Date(rec?.timestamp);
  return Number.isNaN(date.getTime()) ? String(rec?.timestamp || "") : date.toISOString();
}

function modelTurn(rec, started) {
  const thinking = String(rec.thinking || "").trim();
  const reply = String(rec.text || "").trim();
  const error = rec.phase === "error" ? String(rec.error || "").trim() : "";
  if (!thinking && !reply && !error) return "";
  const at = esc(stampOf(rec));
  const spent = spentHtml(spentMs(started, rec));
  const body = [
    thinking
      ? `<details class="think-fold"><summary><span class="think-label">Thinking</span>${hint("thinking")}</summary><pre class="think">${paint(thinking)}</pre></details>`
      : "",
    reply ? saidHtml(reply) : "",
    error ? `<pre class="turn-err">${esc(error)}</pre>` : "",
  ].join("");
  return `<article class="turn" data-key="done:${at}" data-at="${at}">
      ${spent}
      <details class="turn-fold" open>
        <summary class="turn-top"><time>${esc(clock(rec.timestamp))}</time></summary>
        ${body}
      </details>
    </article>`;
}

/**
 * The newest pass, newest turn first: what the model wrote, with the tool it called under that turn.
 *
 * @param {object|null|undefined} card
 */
export function renderConversation(card) {
  const events = card?.events || [];
  const units = [];
  let current = [];
  const flush = () => {
    if (current.length) units.push(`<div class="beat">${current.join("")}</div>`);
    current = [];
  };
  let openStart = null;
  let latestTurn = -1;
  const stillWriting = new Set(["start", "continue"]);
  events.forEach((rec, index) => {
    if (rec.kind === "llm") {
      flush();
      if (stillWriting.has(rec.phase)) {
        if (rec.phase === "start") openStart = rec;
        return;
      }
      const turn = modelTurn(rec, openStart);
      openStart = null;
      if (turn) {
        current.push(turn);
        latestTurn = units.length;
      }
      return;
    }
    if (rec.kind === "tool") {
      const at = esc(stampOf(rec));
      const live = toolIsLive(events, index) && card?.status === "open" ? " ongoing" : "";
      current.push(
        `<p class="tool-mark${live}" data-key="tool:${at}:${esc(rec.name || "")}">${esc(toolMark(rec))}${hint(rec.name, toolHint(rec.name))}<button type="button" class="link-arrow" aria-label="Show or hide this step"></button></p>`
      );
    }
  });
  flush();
  if (card?.status === "open" && latestTurn >= 0) {
    const since = openStart || lastEvent(events);
    const at = esc(stampOf(since));
    let html = units[latestTurn]
      .replace(/data-key="done:[^"]+"/, `data-key="live:${at}"`)
      .replace('class="turn"', 'class="turn ongoing"')
      .replace(/class="tool-mark"/g, 'class="tool-mark ongoing"');
    if (since && stillWriting.has(since.phase)) {
      html = html.replace(
        /<span class="spent">[^<]*<\/span>/,
        `<span class="spent" data-since="${at}">0s</span>`
      );
    }
    units[latestTurn] = html;
  }
  const body = units.reverse().join("") || '<p class="quiet">No reasoning in this pass.</p>';
  return `<aside class="talk">
    <h2>Reasoning</h2>
    ${body}
  </aside>`;
}
