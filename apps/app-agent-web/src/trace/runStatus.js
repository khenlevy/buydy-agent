import {
  exchangeLabel,
  exchangeRotation,
  openBatchSize,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { findLast, share, TOOL_LABELS, toolSymbol } from "./traceFormat.js";
import {
  latestScreen,
  listedField,
  matchedFromSummary,
  openCycleRecords,
  parseOpenSweep,
  screenSymbols,
} from "./screenRecords.js";

function exchangeOf(symbol, now) {
  const session = symbolExchangeSession(symbol, now);
  return session.known ? session.exchange : null;
}

function regionByExchange(rotation) {
  const map = new Map();
  for (const row of [
    rotation.previous,
    rotation.next,
    ...(rotation.open || []),
    ...(rotation.upcoming || []),
  ]) {
    if (row?.exchange) map.set(row.exchange, row.region || row.exchange);
  }
  return map;
}

function sessionRowsByExchange(rotation) {
  return new Map(
    [...rotation.open, ...rotation.upcoming, rotation.previous]
      .filter(Boolean)
      .map((item) => [item.exchange, item])
  );
}

/** Which names the latest screen stored, and whether the census stands in for them. */
function screenContext(records, family) {
  const screen = latestScreen(records, family);
  const fieldListed = listedField(screen);
  const sweep = parseOpenSweep(screen?.summary);
  const useCensus = fieldListed.length === 0 && sweep.length > 0;
  const listed = fieldListed.length ? fieldListed : useCensus ? [] : screenSymbols(screen);
  const screenAt = screen?.time || screen?.timestamp || "";
  return { screen, sweep, useCensus, listed, screenAt };
}

function isOpenRotationSession(session, openCodes) {
  return session?.known && session.isOpen === true && openCodes.has(session.exchange);
}

/** The open exchange this pass is walking: the reading name, a listed name, the census, then the first open market. */
function pickWalkedExchange({ reading, listed, useCensus, rotation, openCodes, now }) {
  if (isOpenRotationSession(reading, openCodes)) return reading.exchange;
  for (const symbol of listed) {
    const session = symbolExchangeSession(symbol, now);
    if (isOpenRotationSession(session, openCodes)) return session.exchange;
  }
  const censusExchange =
    useCensus && reading?.known && reading.exchange ? exchangeLabel(reading.exchange).exchange : "";
  return censusExchange || rotation.open[0]?.exchange || null;
}

/** Symbols closed by a successful close_research_case. With a census, only closes after the screen count. */
function closedSymbols(records, useCensus, screenAt) {
  const closed = new Set();
  for (const rec of records) {
    if (rec?.kind !== "tool" || rec?.name !== "close_research_case" || rec?.ok === false) continue;
    if (useCensus && screenAt) {
      const at = rec.time || rec.timestamp || "";
      if (String(at) < String(screenAt)) continue;
    }
    const symbol = toolSymbol(rec);
    if (symbol) closed.add(symbol);
  }
  return closed;
}

function censusTotals(sweep) {
  const totals = new Map();
  for (const item of sweep) {
    const label = exchangeLabel(item.exchange);
    const prev = totals.get(label.exchange) || {
      exchange: label.exchange,
      region: label.region,
      total: 0,
    };
    prev.total += item.count;
    totals.set(label.exchange, prev);
  }
  return totals;
}

function closedOnExchange(closed, exchange, now) {
  let done = 0;
  for (const symbol of closed) {
    const session = symbolExchangeSession(symbol, now);
    if (!session.known) continue;
    if (exchangeLabel(session.exchange).exchange === exchange) done += 1;
  }
  return done;
}

/** Census buckets: totals per exchange label, done = closed names on that exchange. */
function censusMarkets({ sweep, closed, sessionRows, now }) {
  const markets = new Map();
  for (const bucket of censusTotals(sweep).values()) {
    const sessionRow = sessionRows.get(bucket.exchange) || null;
    const done = closedOnExchange(closed, bucket.exchange, now);
    markets.set(bucket.exchange, {
      ...bucket,
      region: sessionRow?.region || bucket.region,
      done: Math.min(done, bucket.total),
      batchTotal: openBatchSize(bucket.total),
      batchDone: Math.min(done, openBatchSize(bucket.total)),
      isOpen: Boolean(sessionRow?.isOpen),
      closesAt: sessionRow?.closesAt || null,
      timezone: sessionRow?.timezone || null,
    });
  }
  return markets;
}

/** Listed-name buckets per exchange. `names` is kept until the batch is filled. */
function listedMarkets({ listed, closed, rotation, openCodes, sessionRows, now }) {
  const regionOf = regionByExchange(rotation);
  const markets = new Map();
  for (const symbol of listed) {
    const exchange = exchangeOf(symbol, now) || "";
    if (!exchange) continue;
    const bucket = markets.get(exchange) || {
      exchange,
      region: regionOf.get(exchange) || exchange,
      done: 0,
      total: 0,
      isOpen: openCodes.has(exchange),
      closesAt: sessionRows.get(exchange)?.closesAt || null,
      timezone: sessionRows.get(exchange)?.timezone || null,
    };
    bucket.total += 1;
    if (closed.has(symbol)) bucket.done += 1;
    const names = bucket.names || [];
    names.push(symbol);
    bucket.names = names;
    markets.set(exchange, bucket);
  }
  return markets;
}

/** Fill the open-batch counts of listed buckets (census buckets already have them). */
function fillBatchCounts(marketList, closed) {
  for (const bucket of marketList) {
    if (bucket.batchTotal != null) continue;
    const names = Array.isArray(bucket.names) ? bucket.names : [];
    const batchTotal = openBatchSize(names.length);
    const slice = names.slice(0, batchTotal);
    bucket.batchTotal = batchTotal;
    bucket.batchDone = slice.filter((symbol) => closed.has(symbol)).length;
    delete bucket.names;
  }
}

/** Stored matchedCount, raised to the summary's count when that one is larger. */
function matchedCount(screen, family) {
  const summaryMatched = matchedFromSummary(screen?.summary, family);
  let matched = Number(screen?.matchedCount);
  if (!Number.isFinite(matched) || (summaryMatched && summaryMatched > matched)) {
    matched = summaryMatched;
  }
  return Number.isFinite(matched) ? matched : null;
}

function isEtfScreenCall(rec) {
  return (
    rec.kind === "tool" &&
    (rec.name === "screen_etf_heatmap" || rec.name === "screen_etfs") &&
    rec.ok !== false
  );
}

/** What the pass in flight is doing: model writing since, ETF screen calls, last tool. */
function cyclePulse(records) {
  const cycle = openCycleRecords(records);
  const lastLlm = findLast(cycle, (rec) => rec.kind === "llm");
  const lastTool = findLast(cycle, (rec) => rec.kind === "tool");
  return {
    writingSince: lastLlm?.phase === "start" ? lastLlm.time || lastLlm.timestamp || null : null,
    etfCalls: cycle.filter(isEtfScreenCall).length,
    lastToolLabel: lastTool ? TOOL_LABELS[lastTool.name] || lastTool.name || "a tool" : "",
    lastToolSymbol: lastTool ? toolSymbol(lastTool) : "",
  };
}

function namesOnExchange(listed, exchange, now) {
  return listed.filter((symbol) => exchangeOf(symbol, now) === exchange);
}

/** Overall done/total, and the walked, previous, and next market buckets. */
function marketCounts({ useCensus, listed, marketList, markets, walked, rotation }) {
  const overallDone = marketList.reduce((sum, bucket) => sum + bucket.done, 0);
  const overallTotal = useCensus
    ? marketList.reduce((sum, bucket) => sum + bucket.total, 0)
    : listed.length;
  return {
    overallDone,
    overallTotal,
    walkedBucket: walked ? markets.get(walked) : null,
    prevBucket: rotation.previous ? markets.get(rotation.previous.exchange) : null,
    nextBucket: rotation.next ? markets.get(rotation.next.exchange) : null,
  };
}

function bucketPct(bucket) {
  return share(bucket?.done || 0, bucket?.total || 0);
}

/**
 * Current pass: which open market is being walked, scanned count on that screen,
 * and the previous and next exchange.
 *
 * A stock screen summary keeps six preview names and a separate open-market census
 * (`AS 15, JSE 59, …`). When the full symbol list was not stored, the census is
 * the universe. Closes count only after that screen.
 *
 * @param {{ records?: object[], investigating?: string, live?: boolean, now?: Date, family?: 'stock'|'etf' }} input
 */
export function buildRunStatus({
  records = [],
  investigating = "",
  live = false,
  now = new Date(),
  family = "stock",
} = {}) {
  const rotation = exchangeRotation(now);
  const { screen, sweep, useCensus, listed, screenAt } = screenContext(records, family);
  const reading = investigating ? symbolExchangeSession(investigating, now) : null;
  const openCodes = new Set(rotation.open.map((item) => item.exchange));
  const walked = pickWalkedExchange({
    reading,
    listed,
    useCensus,
    rotation,
    openCodes,
    now,
  });
  const row = rotation.open.find((item) => item.exchange === walked) || null;
  const closed = closedSymbols(records, useCensus, screenAt);
  const marketNames = walked ? namesOnExchange(listed, walked, now) : [];
  const finishedNames = marketNames.filter((symbol) => closed.has(symbol));
  const nextNames = rotation.next ? namesOnExchange(listed, rotation.next.exchange, now) : [];
  const nextFinished = nextNames.filter((symbol) => closed.has(symbol));
  const sessionRows = sessionRowsByExchange(rotation);
  const markets = useCensus
    ? censusMarkets({ sweep, closed, sessionRows, now })
    : listedMarkets({ listed, closed, rotation, openCodes, sessionRows, now });
  const marketList = [...markets.values()].sort(
    (a, b) => b.total - a.total || a.region.localeCompare(b.region)
  );
  fillBatchCounts(marketList, closed);
  const counts = marketCounts({ useCensus, listed, marketList, markets, walked, rotation });
  const pulse = cyclePulse(records);
  return {
    family,
    census: useCensus,
    investigating,
    live,
    walked,
    row,
    previous: rotation.previous,
    next: rotation.next,
    scanned: useCensus ? counts.overallDone : new Set(finishedNames).size,
    onScreen: useCensus ? counts.walkedBucket?.total || 0 : marketNames.length,
    marketDone: marketNames.length > 0 && finishedNames.length === marketNames.length,
    nextScanned: nextFinished.length,
    nextOnScreen: nextNames.length,
    prevDone: counts.prevBucket?.done || 0,
    prevTotal: counts.prevBucket?.total || 0,
    prevPct: bucketPct(counts.prevBucket),
    currentPct: bucketPct(counts.walkedBucket),
    nextPct: bucketPct(counts.nextBucket),
    overallDone: counts.overallDone,
    overallTotal: counts.overallTotal,
    overallPct: share(counts.overallDone, counts.overallTotal),
    markets: marketList,
    lead: (walked && markets.get(walked)) || marketList[0] || null,
    matched: matchedCount(screen, family),
    hasScreen: Boolean(screen),
    screenAt,
    ...pulse,
  };
}
