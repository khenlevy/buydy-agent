import { bookBrief } from "./bookView.js";
import { buildRunStatusPair, runCopy } from "./runCopy.js";
import { clip, clock, findLast, fmtMs, gatewayWord } from "./traceFormat.js";
import { findLiveCard, groupAgentTrace, investigatingSymbol } from "./traceRecords.js";

const SLOW_MODEL_MS = 3 * 60 * 1000;
const PASSES_SHOWN = 6;
const TOOLS_PER_PASS = 6;

function finishedModelCalls(events) {
  const rows = [];
  for (const rec of events) {
    if (rec.kind !== "llm" || rec.phase === "start") continue;
    const ms = Number(rec.durationMs);
    if (!Number.isFinite(ms)) continue;
    const fail = rec.phase === "error" ? " fail" : "";
    rows.push({ ms, label: `${fmtMs(ms)}${fail}` });
  }
  return rows;
}

/** A model call with no reply yet: still running on an open pass, else cut off. */
function pendingModelCall(card, events) {
  const last = findLast(events, (rec) => rec.kind === "llm");
  if (last?.phase !== "start") return null;
  if (card.status !== "open") return { ms: 0, label: "cut off" };
  const elapsed = Date.now() - new Date(last.timestamp || last.time).getTime();
  if (!Number.isFinite(elapsed) || elapsed < 0) return null;
  return { ms: elapsed, label: `${fmtMs(elapsed)} running` };
}

function modelCalls(card) {
  const events = card.events || [];
  const rows = finishedModelCalls(events);
  const pending = pendingModelCall(card, events);
  if (pending) rows.push(pending);
  return rows;
}

/** "model 1m 5s, 3m 0s running · slow read", or "" when the card is missing or made no call. */
function modelLine(card, indent) {
  if (!card) return "";
  const rows = modelCalls(card);
  if (!rows.length) return "";
  const slow = rows.some((row) => row.ms >= SLOW_MODEL_MS);
  const pad = indent ? "  " : "";
  return `${pad}model ${rows.map((row) => row.label).join(", ")}${slow ? " · slow read" : ""}`;
}

function cycleStartOf(card) {
  return (card?.events || []).find((rec) => rec.kind === "cycle_start");
}

function toolLine(rec) {
  const args = rec.arguments || {};
  const bits = [
    rec.name || "tool",
    args.buydySymbol || args.symbol || "",
    args.outcome || "",
    rec.ok === false ? "fail" : "ok",
  ].filter(Boolean);
  return `  ${bits.join(" ")}`;
}

function passBrief(card) {
  const head = [
    clock(card.startedAt || card.timestamp),
    card.status,
    card.brokerKind || "",
    gatewayWord(cycleStartOf(card)),
  ]
    .filter(Boolean)
    .join(" · ");
  const close = [
    card.caseSymbol || card.investigating || "",
    card.caseStatus || "",
    card.failure || card.error ? clip(card.failure || card.error, 120) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const tools = (card.events || [])
    .filter((rec) => rec.kind === "tool")
    .slice(-TOOLS_PER_PASS)
    .map(toolLine);
  const lastLlm = findLast(card.events, (rec) => rec.kind === "llm");
  const waiting =
    card.status === "open" && lastLlm?.phase === "start" && tools.length === 0
      ? "  model call in flight"
      : "";
  return [head, modelLine(card, true), close ? `  ${close}` : "", waiting, ...tools]
    .filter(Boolean)
    .join("\n");
}

/**
 * Short text of the same trail as trace.html. One screen, no prompts.
 *
 * @param {object[]} records
 * @param {{ book?: object|null }} [context]
 */
export function formatAgentTraceText(records = [], context = {}) {
  const cards = groupAgentTrace(records).slice(-PASSES_SHOWN).reverse();
  const liveCard = findLiveCard(cards);
  const latest = liveCard || cards[0] || null;
  const start = cycleStartOf(latest);
  const book = context.book || findLast(latest?.events, (rec) => rec.book)?.book || null;
  const { stocks: status, etfs } = buildRunStatusPair({
    records,
    investigating: investigatingSymbol(liveCard) || "",
    live: Boolean(liveCard),
  });
  const focus = latest?.nextFocus ? `next ${clip(latest.nextFocus, 160)}` : "";
  const now = [
    "Now",
    [
      liveCard ? "running" : "stopped",
      start?.brokerKind || latest?.brokerKind || "",
      gatewayWord(start),
    ]
      .filter(Boolean)
      .join(" · "),
    status.investigating ? `reading ${status.investigating}` : "no company open",
    modelLine(latest, false),
    runCopy(status).line,
    runCopy(etfs).line,
    bookBrief(book),
    focus,
  ]
    .filter(Boolean)
    .join("\n");
  const passes = cards.map(passBrief).join("\n\n");
  return `${now}\n\nPasses\n${passes || "none"}`;
}
