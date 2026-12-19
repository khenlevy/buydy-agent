import { minutesUntil } from "@buydy/se-agent";
import { buildRunStatus } from "./runStatus.js";
import { clock, clockPair, countWords, esc, leadTime } from "./traceFormat.js";

/** Open-batch progress for the lead market, or done/total for a closed one. */
function marketProgress(bucket, now = new Date()) {
  if (!bucket) return "";
  const batchTotal = Number(bucket.batchTotal);
  const batchDone = Number(bucket.batchDone);
  if (bucket.isOpen && batchTotal > 0) {
    const minsLeft = bucket.closesAt ? minutesUntil(bucket.closesAt, now) : 0;
    const leftMs = minsLeft == null ? 0 : minsLeft * 60_000;
    const left = leadTime(leftMs);
    if (batchDone >= batchTotal && leftMs > 0) {
      return `${bucket.exchange} batch finished with ${left} left. Raise AGENT_OPEN_BATCH_PERCENT.`;
    }
    return `${bucket.exchange}: ${batchDone} of ${batchTotal}. Closes in ${left}.`;
  }
  const until = bucket.isOpen && bucket.closesAt ? clockPair(bucket.closesAt, bucket.timezone) : "";
  let clockNote = " That market is closed now.";
  if (bucket.isOpen) clockNote = until ? ` Open until ${until}.` : "";
  return `${bucket.region}: ${bucket.done} of ${bucket.total} names closed.${clockNote}`;
}

function nowSentence(status) {
  const on = status.investigating ? ` It is on ${status.investigating}.` : "";
  if (status.family === "etf" && status.live && !status.etfCalls) {
    return `This pass has not called the ETF screen.${on}`;
  }
  if (!status.live) {
    return "No pass is running. These numbers are from the last screen in the log.";
  }
  const where = status.investigating
    ? `This pass is on ${status.investigating}.`
    : "This pass has not opened a name yet.";
  const writing = status.writingSince ? " The model is writing the next step." : "";
  const forSymbol = status.lastToolSymbol ? ` for ${status.lastToolSymbol}` : "";
  const step = status.lastToolLabel ? ` Last step was ${status.lastToolLabel}${forSymbol}.` : "";
  return `${where}${writing}${step}`;
}

function factSentence(status) {
  const label = status.family === "etf" ? "ETF screen" : "stock screen";
  if (!status.hasScreen) {
    return status.family === "etf"
      ? "No ETF screen is in this log. The rows below are the saved slate, not a scan."
      : "No stock screen is in this log.";
  }
  const when = status.screenAt ? ` at ${clock(status.screenAt)}` : "";
  const matched =
    status.matched != null
      ? `Latest ${label} matched ${countWords(status.matched)} names${when}.`
      : `Latest ${label}${when}.`;
  if (status.census) {
    const markets = status.markets?.length || 0;
    return `${matched} ${countWords(status.overallTotal)} of them were on ${countWords(markets)} markets open at that time. ${countWords(status.overallDone)} of those names have been closed since. The count stays put while the model is still writing one name.`;
  }
  if (!status.overallTotal) {
    return `${matched} This screen did not keep a name list.`;
  }
  const stored =
    status.matched != null && status.matched > status.overallTotal
      ? ` The line below counts the ${countWords(status.overallTotal)} names stored with the screen, out of ${countWords(status.matched)} matched.`
      : "";
  return `${matched} ${countWords(status.overallDone)} of ${countWords(status.overallTotal)} stored names are closed.${stored}`;
}

/**
 * The sentences shown in a run strip and served as trace-status.json.
 *
 * @param {ReturnType<typeof buildRunStatus>} status
 */
export function runCopy(status) {
  const leadBucket = status.lead || null;
  const others = (status.markets || []).filter(
    (bucket) => bucket.exchange !== leadBucket?.exchange
  );
  const now = nowSentence(status);
  const fact = factSentence(status);
  const lead = marketProgress(leadBucket);
  const othersText = others
    .map(
      (bucket) =>
        `${bucket.region} ${bucket.done}/${bucket.total}${bucket.isOpen ? "" : " closed now"}`
    )
    .join(" · ");
  const othersLabel = others.length
    ? `Show ${others.length} other market${others.length === 1 ? "" : "s"}`
    : "";
  const line = [now, fact, lead].filter(Boolean).join(" ");
  return {
    line,
    now,
    fact,
    lead,
    others: othersText,
    othersLabel,
    writingSince: status.writingSince || "",
    overall: status.overallPct == null ? "" : `${status.overallPct}%`,
    markets: lead || fact,
  };
}

/**
 * Stock and ETF run status for the same records and focus.
 *
 * @param {{ records: object[], investigating: string, live: boolean }} shared
 */
export function buildRunStatusPair(shared) {
  return {
    stocks: buildRunStatus(shared),
    etfs: buildRunStatus({ ...shared, family: "etf" }),
  };
}

/**
 * @param {ReturnType<typeof buildRunStatus>} status
 * @param {string} cycle `stocks` or `etfs`; the page script updates by this name.
 */
export function runStrip(status, cycle) {
  const copy = runCopy(status);
  const more = `<details class="more-markets" data-more${copy.others ? "" : " hidden"}><summary data-others-label>${esc(copy.othersLabel || "Show other markets")}</summary><p data-others>${esc(copy.others)}</p></details>`;
  return `<div class="cycle" data-cycle="${esc(cycle)}">
      <p class="cycle-now" data-now data-since="${esc(copy.writingSince)}">${esc(copy.now)}</p>
      <p class="cycle-elapsed" data-elapsed hidden></p>
      <p class="cycle-fact" data-fact>${esc(copy.fact)}</p>
      <p class="cycle-lead" data-lead>${esc(copy.lead)}</p>
      ${more}
    </div>`;
}
