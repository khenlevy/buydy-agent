import { renderDataTable } from "@buydy/cl-table/render";
import { getMetricsMapByType } from "@buydy/iso-business-types";
import {
  activeSaleCooldown,
  activeVenueCooldown,
  clearsBuyQualityBar,
  compareSeatedQuality,
  computePortfolioBudget,
  inspectBuyQualityBar,
  symbolExchangeSession,
} from "@buydy/se-agent";
import { bookStanding } from "./accountView.js";
import { bookFrom, marketWords } from "./bookView.js";
import { esc, money } from "./traceFormat.js";
import { findLiveCard, investigatingSymbol } from "./traceRecords.js";

const BOARD_ROWS = 12;
const SHOW = 3;

function asOpportunity(value) {
  if (!value) return null;
  if (typeof value === "string") return { symbol: value, type: "", oneLiner: "", signs: null };
  if (!value.symbol) return null;
  return value;
}

/** Seated names (picks.json first, else the newest settled policy row) and the live focus. */
function boardFrom(cards, filePicks = null) {
  const live = findLiveCard(cards);
  const settled = cards.find((card) => Array.isArray(card.opportunities) && card.status !== "open");
  const source = settled || cards.find((card) => Array.isArray(card.opportunities));
  const fromFile = Array.isArray(filePicks?.opportunities) ? filePicks.opportunities : [];
  const held = (fromFile.length ? fromFile : source?.opportunities || [])
    .map(asOpportunity)
    .filter(Boolean)
    .sort(compareSeatedQuality);
  return {
    stocks: held.filter((row) => row.type !== "etf").slice(0, BOARD_ROWS),
    etfs: held.filter((row) => row.type === "etf").slice(0, BOARD_ROWS),
    dropped: (fromFile.length ? filePicks?.dropped : null) || source?.droppedOpportunity || null,
    investigating: investigatingSymbol(live) || source?.investigating || "",
    live: Boolean(live),
  };
}

function tally(row) {
  const groups = { won: [], lost: [], tie: [], missing: [] };
  for (const item of Array.isArray(row?.compared) ? row.compared : []) {
    if (!item?.metric) continue;
    const bucket = bucketOf(item);
    if (groups[bucket]) groups[bucket].push(item);
  }
  return {
    groups,
    ahead: groups.won.length,
    behind: groups.lost.length,
    even: groups.tie.length,
    missing: groups.missing.length,
  };
}

const DIRECTION_WORDS = {
  lower: "lower is better",
  higher: "higher is better",
};
const RESULT_WORDS = { won: "won", lost: "lost" };

function notSharedLine(item) {
  const other = item.otherSymbol || "the other name";
  const name = String(item.metric || "");
  if (item.value == null && item.other != null) {
    return `${name}: missing on this name, ${other} has ${fmtReading(name, item.other)}`;
  }
  if (item.value != null && item.other == null) {
    return `${name}: ${fmtReading(name, item.value)} here, missing on ${other}`;
  }
  return `${name}: not shared`;
}

/** One board comparison round in words. */
function comparisonLine(item) {
  if (!item?.metric) return "";
  if (item.result === "missing_here") return `${item.metric}: missing on this name`;
  if (item.result === "missing_other")
    return `${item.metric}: missing on ${item.otherSymbol || "the other name"}`;
  if (item.result === "missing_both") return `${item.metric}: missing on both`;
  if (item.result === "not_shared") return notSharedLine(item);
  const direction = Object.hasOwn(DIRECTION_WORDS, item.direction)
    ? DIRECTION_WORDS[item.direction]
    : "";
  const word = Object.hasOwn(RESULT_WORDS, item.result) ? RESULT_WORDS[item.result] : "tie";
  return `${item.metric}: ${item.value} vs ${item.other}${direction ? `, ${direction}` : ""}, ${word}`;
}

function bucketOf(item) {
  const result = String(item?.result || "");
  if (result === "not_scored") return "skip";
  if (result === "win" || result === "won") return "won";
  if (result === "loss" || result === "lost") return "lost";
  if (result === "EVEN_ROUND" || result === "tie") return "tie";
  if (result.startsWith("missing") || result === "not_shared") return "missing";
  return "tie";
}

function hintButton(text) {
  const safe = esc(text).replace(/"/g, "&quot;");
  return `<button type="button" class="hint" aria-label="${safe}" data-hint="${safe}">i</button>`;
}

let metricDescriptions;

function metricDescriptionsByName() {
  if (metricDescriptions) return metricDescriptions;
  metricDescriptions = new Map();
  for (const metric of Object.values(getMetricsMapByType())) {
    const name = metric?.displayName || metric?.label;
    if (name && metric.description) metricDescriptions.set(name, String(metric.description));
  }
  return metricDescriptions;
}

function humanize(text) {
  return String(text)
    .replace(/\(decimal(?:, [^)]*)?\)/gi, "")
    .replace(/\bAbsolute\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function shortText(text) {
  const clean = humanize(text);
  const sentence = clean.split(". ")[0].replace(/\.$/, "").trim();
  const cut = sentence.length > 120 ? `${sentence.slice(0, 117)}…` : sentence;
  return `${cut}.`;
}
function metricExplain(name) {
  const peer = /industry percentile$/i.test(name)
    ? " Ranked against the same industry."
    : /sector percentile$/i.test(name)
      ? " Ranked against the same sector."
      : "";
  const base = name.replace(/ (industry|sector) percentile$/i, "");
  const stored = metricDescriptionsByName().get(base);
  const core = stored ? shortText(stored) : `${base}.`;
  return `${core} This name versus the other.${peer}`.replace(/\s+/g, " ").trim();
}

const GROUP_HINT = {
  Ahead: "This name is better than the other on these metrics.",
  Behind: "The other name is better on these metrics.",
  Even: "Too close to call. The gap is small.",
  "Not compared": "A number is missing, so this one was not scored.",
};

function fmtPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "";
  const pct = Math.round(n * 1000) / 10;
  return `${Number.isInteger(pct) ? pct : pct}%`;
}

function isPercentMetric(name) {
  return /percentile/i.test(name) || /^label:/i.test(name);
}

function isFractionMetric(name) {
  return /margin|yield|return on equity|cash return|drawdown|distance|gap/i.test(name);
}

/** One stored reading: peer percentiles as percents, ratios shortened. */
function fmtReading(name, value) {
  if (value == null || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  if (isPercentMetric(name) || (isFractionMetric(name) && Math.abs(n) <= 2)) return fmtPct(n);
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function roundName(item) {
  const name = String(item?.metric || "");
  if (!item?.level || /percentile/i.test(name)) return name;
  return `${name} ${item.level} percentile`;
}

function roundBody(item) {
  if (bucketOf(item) === "missing") {
    const line = comparisonLine(item);
    const cut = line.indexOf(": ");
    return cut >= 0 ? line.slice(cut + 2) : line;
  }
  const name = String(item.metric || "");
  const left = item.candidatePct != null ? item.candidatePct : item.value;
  const right = item.boardPct != null ? item.boardPct : item.other;
  return `${fmtReading(item.candidatePct != null ? `${name} percentile` : name, left)} vs ${fmtReading(item.boardPct != null ? `${name} percentile` : name, right)}`;
}

function roundHtml(item, tone) {
  if (!item?.metric) return "";
  const name = roundName(item);
  const direction = Object.hasOwn(DIRECTION_WORDS, item.direction)
    ? DIRECTION_WORDS[item.direction]
    : "";
  const explain = direction
    ? `${metricExplain(name)} ${direction.charAt(0).toUpperCase()}${direction.slice(1)}.`
    : metricExplain(name);
  return `<li class="${tone}"><span class="metric-name">${esc(name)}</span>${hintButton(explain)}<span class="metric-vs">${esc(roundBody(item))}</span></li>`;
}

function seatEntryLine(reason) {
  const text = String(reason || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "No seat note yet.";
  const sentences = text.split(/(?<=\.)\s+/);
  const hit = sentences.find((sentence) =>
    /takes the seat from |beats weakest |^After \d+ rounds with |Filled an open spot\./.test(
      sentence
    )
  );
  if (hit) return hit.endsWith(".") ? hit : `${hit}.`;
  const rest = sentences.filter((sentence) => !/^Thesis:/.test(sentence));
  const first = (rest[0] || sentences[0] || text).trim();
  return first.endsWith(".") ? first : `${first}.`;
}

function ordinal(n) {
  const value = Math.round(n);
  const teen = value % 100;
  if (teen >= 11 && teen <= 13) return `${value}th`;
  const last = value % 10;
  if (last === 1) return `${value}st`;
  if (last === 2) return `${value}nd`;
  if (last === 3) return `${value}rd`;
  return `${value}th`;
}

function weakestPercentile(row) {
  let weakest = null;
  const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
  for (const [key, raw] of Object.entries(signs)) {
    const sector = key.startsWith("sector:");
    const industry = key.startsWith("industry:");
    if (!sector && !industry) continue;
    const value = Number(raw);
    // A stored 0 is the bottom of the scale, and on this board it is the zero-debt
    // reading (raw 0) rather than a peer rank. Do not call that the weak spot.
    if (!Number.isFinite(value) || value <= 0) continue;
    if (!weakest || value < weakest.value) {
      weakest = { name: key.slice(key.indexOf(":") + 1), value };
    }
  }
  return weakest;
}

function fmtAdv(value) {
  const n = Number(value);
  if (!(n > 0)) return null;
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}k`;
  return `$${Math.round(n)}`;
}

function placeShort(symbol) {
  const parts = marketWords(symbol).split(" · ");
  if (parts.length < 4) return marketWords(symbol);
  return `${parts[1]} · ${parts[3]}`;
}

function seatHtml(row) {
  const symbol = symbolOf(row);
  return `<span class="sym">${esc(symbol)}</span><span class="market">${esc(placeShort(symbol))}</span>`;
}

function fmtConviction(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function fmtUpside(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const pct = Math.round(n * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

function fmtRatio(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function thesisHtml(row) {
  const conviction = fmtConviction(row?.conviction);
  const head = conviction == null ? "Conviction —" : `Conviction ${conviction}`;
  if (row?.type === "etf") {
    const label = String(row.etfLabel || "ETF");
    const adv = fmtAdv(row?.averageDailyDollarVolume20Usd);
    const sub = [label, adv ? `ADV ${adv}` : ""].filter(Boolean).join(" · ");
    return `<span class="edge"><span class="edge-line">${esc(head)}</span><span class="edge-sub">${esc(sub)}</span></span>`;
  }
  const upside = fmtUpside(row?.upsidePct ?? row?.signs?.ValuationDCF_Upside);
  const cash = String(row?.cashQuality?.quality || "").toUpperCase();
  const roe = fmtUpside(row?.cashQuality?.cashRoe ?? row?.signs?.CashROECurrent);
  const conv = fmtRatio(row?.cashQuality?.fcfConversion ?? row?.signs?.FCFConversionCurrent);
  const adv = fmtAdv(row?.averageDailyDollarVolume20Usd);
  const lead = [head, upside ? `DCF ${upside}` : ""].filter(Boolean).join(" · ");
  const tail = [
    cash ? `Cash ${cash}` : "",
    roe ? `CashROE ${roe}` : "",
    conv ? `FCF conv ${conv}x` : "",
    adv ? `ADV ${adv}` : "",
  ].filter(Boolean);
  const sub = tail.length ? `<span class="edge-sub">${esc(tail.join(" · "))}</span>` : "";
  return `<span class="edge"><span class="edge-line">${esc(lead)}</span>${sub}</span>`;
}

const BUDGET_WORDS = {
  new_buys_halted: "Buys halted",
  max_open_positions_exceeded: "Position slots full",
  reserved_cash_exceeded: "Cash floor",
  max_deployed_exceeded: "Budget full",
  insufficient_cash: "Not enough cash",
  account_unavailable: "Account unread",
};

function buyBarLabel(row) {
  const blocker = inspectBuyQualityBar(row).blockers.find((line) => !/ missing/.test(line));
  const text = blocker || inspectBuyQualityBar(row).blockers[0] || "";
  if (!text) return "Buy bar not clear";
  return `Buy bar: ${text.replace(/Current/g, "").replace(/([a-z])([A-Z])/g, "$1 $2")}`;
}

function symbolOf(row) {
  return String(row?.symbol || "").toUpperCase();
}

function sessionOpen(symbol) {
  try {
    const session = symbolExchangeSession(symbol);
    return session?.known === true && session.isOpen === true;
  } catch {
    return false;
  }
}

function budgetOf(book) {
  const account = book?.account;
  const equity = Number(account?.netLiquidationUsd ?? account?.equity ?? account?.cash);
  if (!(equity > 0)) return null;
  return computePortfolioBudget({
    account,
    positions: book.positions || [],
    openOrders: book.orders || [],
    fallbackEquityUsd: null,
  });
}

/**
 * One execution gate per seated name. Rank stays conviction order.
 * The first name that can actually be sent is the next buy.
 *
 * @param {object[]} rows
 * @param {object|null} book
 */
function gatesFor(rows, book) {
  const held = new Set((book?.positions || []).map((row) => symbolOf(row)).filter(Boolean));
  const working = new Set(
    (book?.orders || [])
      .filter((row) => String(row?.side || "").toUpperCase() !== "SELL")
      .map((row) => symbolOf(row))
      .filter(Boolean)
  );
  const budget = budgetOf(book);
  const budgetWord =
    budget && budget.canOpenNewPosition === false
      ? BUDGET_WORDS[budget.blockReason] || "Budget full"
      : "";
  const readiness = book?.readiness || null;
  const focus = symbolOf(readiness);
  /** @type {Map<string, { kind: string, label: string }>} */
  const gates = new Map();
  let ready = "";
  for (const row of rows) {
    const symbol = symbolOf(row);
    if (!symbol) continue;
    let gate;
    if (held.has(symbol)) gate = { kind: "block", label: "Held" };
    else if (working.has(symbol)) gate = { kind: "wait", label: "Working order" };
    else if (activeSaleCooldown(symbol)) gate = { kind: "wait", label: "Sale cooldown" };
    else if (activeVenueCooldown(symbol)) gate = { kind: "wait", label: "Venue cooldown" };
    else if (!clearsBuyQualityBar(row)) {
      gate = { kind: "block", label: buyBarLabel(row) };
    } else if (budgetWord) gate = { kind: "wait", label: `Waiting (${budgetWord})` };
    else if (!sessionOpen(symbol)) gate = { kind: "wait", label: "Queued (Exchange closed)" };
    else if (focus === symbol && readiness?.status === "pending") {
      gate = { kind: "wait", label: "Buy check pending" };
    } else if (!ready) {
      ready = symbol;
      gate = { kind: "ready", label: "Ready — Next buy" };
    } else gate = { kind: "wait", label: "Waiting (Higher conviction is open)" };
    gates.set(symbol, gate);
  }
  return gates;
}

function opponentOf(row) {
  for (const item of Array.isArray(row?.compared) ? row.compared : []) {
    const other = String(item?.otherSymbol || "").toUpperCase();
    if (other) return other;
  }
  const text = String(row?.reason || "");
  const found =
    text.match(/beats weakest(?: seat)?\s+([A-Z0-9]+\.[A-Z0-9]+)/i) ||
    text.match(/takes the seat from\s+([A-Z0-9]+\.[A-Z0-9]+)/i) ||
    text.match(/\bvs\s+([A-Z][A-Z0-9]*\.[A-Z0-9]+)/);
  return found ? found[1].toUpperCase() : "";
}

function auditSummary(row) {
  const reason = String(row?.reason || "");
  const bumped = reason.match(/takes the seat from\s+([A-Z0-9.]+)/i);
  const rounds = tally(row);
  const decisive = rounds.ahead + rounds.behind + rounds.even;
  if (decisive) {
    const other = opponentOf(row);
    const total = decisive + rounds.missing;
    const vs = other ? ` vs ${other}` : "";
    const share = total ? ` (${decisive}/${total} shared)` : "";
    return `Duel: ${rounds.ahead}–${rounds.behind}${vs}${share}`;
  }
  if (bumped) return `Seat audit: bumped ${bumped[1].toUpperCase()}`;
  if (/beats weakest|Filled an open spot/i.test(reason)) return "Seat audit";
  return "";
}

function auditHtml(row) {
  const summary = auditSummary(row);
  if (!summary) return "";
  const reason = seatEntryLine(row.reason);
  const weakest = weakestPercentile(row);
  const weak = weakest
    ? `<p class="seat-note">Weakest percentile: ${esc(weakest.name)} (${esc(ordinal(weakest.value * 100))})</p>`
    : "";
  const shared = Number(row?.sharedRounds);
  const sharedLine = Number.isFinite(shared)
    ? `<p class="seat-note">Shared rounds: ${esc(String(shared))}</p>`
    : "";
  const note =
    reason && reason !== "No seat note yet." ? `<p class="seat-note">${esc(reason)}</p>` : "";
  const rounds = tally(row);
  const tone = { Ahead: "good", Behind: "bad", Even: "even", "Not compared": "wait" };
  const blocks = [
    ["Ahead", rounds.groups.won],
    ["Behind", rounds.groups.lost],
    ["Even", rounds.groups.tie],
    ["Not compared", rounds.groups.missing],
  ]
    .filter(([, items]) => items.length)
    .map(([title, items]) => {
      const kind = tone[title];
      const lines = items.map((item) => roundHtml(item, kind)).join("");
      return `<p class="rounds-h ${kind}">${esc(title)}${hintButton(GROUP_HINT[title])}</p><ul class="compared">${lines}</ul>`;
    })
    .join("");
  return `<details class="why"><summary>${esc(summary)}</summary>${note}${weak}${sharedLine}${blocks}</details>`;
}

function statusHtml(row, gates) {
  const gate = gates.get(symbolOf(row)) || { kind: "wait", label: "Waiting" };
  return `<span class="gate ${esc(gate.kind)}">${esc(gate.label)}</span>${auditHtml(row)}`;
}

function boardColumns(gates, start = 0) {
  return [
    { label: "#", className: "rank", html: (_row, index) => String(start + index + 1) },
    { label: "Candidate", html: seatHtml },
    { label: "Thesis & edge", html: thesisHtml },
    { label: "Status & gate", className: "gate-cell", html: (row) => statusHtml(row, gates) },
  ];
}

function isSell(row) {
  const side = String(row?.side || "").toUpperCase();
  return side === "SELL" || side === "SLD";
}

function sellWords(row) {
  const symbol = String(row.symbol || "").toUpperCase();
  const qty = row.qty != null && row.qty !== "" ? ` ${row.qty}` : "";
  const limit = money(row.limit);
  const price = limit ? ` @ ${limit}` : "";
  const closed = marketWords(symbol).endsWith("closed");
  return `${symbol}${qty}${price}${closed ? ", waits for the market" : ""}`;
}

function sellLine(orders, positions) {
  const sells = (orders || []).filter((row) => row?.symbol && isSell(row));
  const selling = new Set(sells.map((row) => symbolOf(row)));
  const held = (positions || []).map((row) => symbolOf(row)).filter(Boolean);
  const bare = held.filter((symbol) => !selling.has(symbol));
  const sellHtml = sells.length
    ? `<p class="plan-line sell">Sell ${esc(sells.map(sellWords).join(", "))}.</p>`
    : "";
  if (!bare.length) {
    return sellHtml || `<p class="plan-line quiet">No sell order.</p>`;
  }
  const noun = bare.length === 1 ? "holding unprotected" : "holdings unprotected";
  return `${sellHtml}<details class="hold-fold"><summary>${bare.length} ${noun}</summary><p>${esc(bare.join(", "))}</p></details>`;
}

function planLine(rows, gates, noun) {
  if (!rows.length) return `<p class="plan-line">No ${noun} seat yet.</p>`;
  const ready = rows.find((row) => gates.get(symbolOf(row))?.kind === "ready");
  const top = rows[0];
  const topSymbol = symbolOf(top);
  const topGate = gates.get(topSymbol);
  if (ready) {
    const readySymbol = symbolOf(ready);
    const strongerClosed =
      readySymbol !== topSymbol && topGate?.label === "Queued (Exchange closed)";
    const extra = strongerClosed ? ` ${esc(topSymbol)} is stronger, and its market is closed.` : "";
    return `<p class="plan-line buy">${rows.length} saved. Next buy <b>${esc(readySymbol)}</b>.${extra}</p>`;
  }
  const why = topGate?.label || "no gate is open";
  return `<p class="plan-line">${rows.length} saved. No next buy. ${esc(topSymbol)} is first: ${esc(why)}.</p>`;
}

function boardList(title, rows, book, noun, orders, positions, tone) {
  const filled = (rows || []).filter(Boolean);
  const gates = gatesFor(filled, book);
  const shown = filled.slice(0, SHOW);
  const rest = filled.slice(SHOW);
  const table = renderDataTable({
    columns: boardColumns(gates, 0),
    rows: shown,
    empty: "None yet.",
  });
  const more = rest.length
    ? `<details class="tl-more"><summary><span class="shut">Show more</span><span class="open">Show less</span></summary>${renderDataTable(
        {
          columns: boardColumns(gates, SHOW),
          rows: rest,
          empty: "None yet.",
        }
      )}</details>`
    : "";
  return `<article class="plan-box ${tone}">
    <h3>${esc(title)}</h3>
    ${planLine(filled, gates, noun)}
    ${sellLine(orders, positions)}
    ${table}
    ${more}
  </article>`;
}

function etfSymbols(cards, filePicks) {
  const fromFile = Array.isArray(filePicks?.opportunities) ? filePicks.opportunities : [];
  const fromCards = (cards || []).flatMap((card) =>
    Array.isArray(card.opportunities) ? card.opportunities : []
  );
  const symbols = new Set();
  for (const row of [...fromFile, ...fromCards]) {
    if (row?.type === "etf" && row.symbol) symbols.add(String(row.symbol).toUpperCase());
  }
  return symbols;
}

function byKind(rows, etfs, wantEtf) {
  return (rows || []).filter((row) => {
    const symbol = String(row?.symbol || "").toUpperCase();
    return symbol && etfs.has(symbol) === wantEtf;
  });
}

/**
 * Stocks plan and ETFs plan: a one-line next buy, then the finished comparisons.
 *
 * @param {Array<object>} cards newest first
 * @param {object|null} [filePicks] picks.json
 * @param {object|null} [fileBook] book.json
 * @param {Array<object>} [records]
 */
export function renderBoard(
  cards,
  filePicks = null,
  fileBook = null,
  _records = [],
  window = null
) {
  const board = boardFrom(cards, filePicks);
  const savedBook = fileBook?.updatedAt ? fileBook : bookFrom(cards);
  const shownBook = bookStanding(savedBook, window).ok ? savedBook : null;
  const positions = (shownBook?.positions || []).filter((row) => row?.symbol);
  const orders = (shownBook?.orders || []).filter((row) => row?.symbol);
  const etfs = etfSymbols(cards, filePicks);
  return `<section class="plans">
    ${boardList("Stocks plan", board.stocks, shownBook, "stock", byKind(orders, etfs, false), byKind(positions, etfs, false), "stocks")}
    ${boardList("ETFs plan", board.etfs, shownBook, "ETF", byKind(orders, etfs, true), byKind(positions, etfs, true), "etfs")}
  </section>`;
}
