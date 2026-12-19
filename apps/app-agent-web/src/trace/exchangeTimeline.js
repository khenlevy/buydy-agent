import { flagEmojiFromCountryIso, inferCountryIsoFromListing } from "@buydy/iso-business-types";
import { isSessionOpen, STOCK_EXCHANGE_SESSION_DEFS } from "@buydy/iso-opening-hours";
import { exchangeLabel } from "@buydy/se-agent";
import { esc, leadTime, localStamp } from "./traceFormat.js";

const STEP = 60 * 1000;
const COARSE = 5 * 60 * 1000;
const HORIZON = 8 * 24 * 60 * 60 * 1000;
const VISIBLE = 3;

function venues() {
  const byCode = new Map();
  for (const def of Object.values(STOCK_EXCHANGE_SESSION_DEFS)) {
    const code = def.exchangeCode;
    if (!code || code === "BYBIT") continue;
    if (!byCode.has(code)) byCode.set(code, def);
  }
  return [...byCode.entries()];
}

function openAt(list, at) {
  return list.filter(([, session]) => isSessionOpen(session, at)).map(([code]) => code);
}

/** First minute the open set changes inside (lo, hi], or hi when it never matches lo. */
function refineEdge(list, lo, hi, beforeKey) {
  while (hi - lo > STEP) {
    const probe = lo + Math.floor((hi - lo) / 2 / STEP) * STEP;
    if (probe <= lo) break;
    if (openAt(list, new Date(probe)).join(",") === beforeKey) lo = probe;
    else hi = probe;
  }
  return hi;
}

/** Shared open windows through the coming week. One pass, then each edge to the minute. */
function sweep(from, to) {
  const list = venues();
  const start = from.getTime();
  const end = to.getTime();
  const cuts = [{ at: start, key: openAt(list, from).join(",") }];
  for (let t = start + COARSE; t <= end; t += COARSE) {
    const key = openAt(list, new Date(t)).join(",");
    if (key !== cuts[cuts.length - 1].key) cuts.push({ at: t, key });
  }
  const edges = [from];
  for (let i = 1; i < cuts.length; i += 1) {
    const lo = Math.max(start, cuts[i].at - COARSE);
    const at = refineEdge(list, lo, cuts[i].at, cuts[i - 1].key);
    const edge = new Date(at);
    if (edge > edges[edges.length - 1]) edges.push(edge);
  }
  if (edges[edges.length - 1] < to) edges.push(to);
  const windows = [];
  for (let i = 0; i < edges.length - 1 && windows.length < 200; i += 1) {
    const set = openAt(list, edges[i]);
    if (!set.length) continue;
    windows.push({
      from: edges[i],
      to: edges[i + 1],
      exchanges: set,
      clipped: i === edges.length - 2 && edges[i + 1].getTime() === end,
    });
  }
  return windows;
}

/**
 * The three trading sessions people plan around. JSE and TASE keep European hours, so they sit with Europe.
 * A row only changes when one of these sessions starts or ends, not when one venue does.
 */
const SESSION_BY_CONTINENT = Object.freeze({
  Oceania: "Asia-Pacific",
  Asia: "Asia-Pacific",
  Europe: "EMEA",
  Africa: "EMEA",
  Americas: "Americas",
});
const SESSION_BY_EXCHANGE = Object.freeze({ TA: "EMEA" });
const SESSION_ORDER = ["Asia-Pacific", "EMEA", "Americas"];

function placeOf(code) {
  const place = exchangeLabel(code);
  const country = place.region && place.region !== code ? place.region : code;
  return { region: place.continent || "Other", country };
}

function sessionOf(code) {
  return SESSION_BY_EXCHANGE[code] || SESSION_BY_CONTINENT[placeOf(code).region] || "Other";
}

function sessionKey(codes) {
  const open = new Set(codes.map(sessionOf));
  return SESSION_ORDER.concat(["Other"]).filter((name) => open.has(name));
}

/** Joins back-to-back windows while the same sessions are open. */
function overlapBlocks(windows) {
  const blocks = [];
  for (const window of windows) {
    const sessions = sessionKey(window.exchanges);
    const last = blocks[blocks.length - 1];
    const joins =
      last &&
      last.to.getTime() === window.from.getTime() &&
      last.sessions.join("|") === sessions.join("|");
    const block = joins
      ? last
      : {
          from: window.from,
          to: window.to,
          sessions,
          clipped: false,
        };
    if (!joins) blocks.push(block);
    block.to = window.to;
    block.clipped = window.clipped;
  }
  return blocks;
}

function sessionTitle(sessions) {
  if (sessions.length === 1) return `${sessions[0]} only`;
  return `${sessions.join(" + ")} overlap`;
}

function hourStamp(date) {
  return localStamp(date, "h");
}

function dayStamp(date) {
  return localStamp(date, "w");
}

const LUNCH_GAP = 2 * 60 * 60 * 1000;

/** Each venue's open runs across the sweep. A lunch break does not end a run. */
function venueRuns(windows) {
  const runs = new Map();
  for (const window of windows) {
    for (const code of window.exchanges) {
      if (!runs.has(code)) runs.set(code, []);
      const list = runs.get(code);
      const tail = list[list.length - 1];
      const run = tail && window.from - tail.to <= LUNCH_GAP ? tail : { code, from: window.from };
      if (run !== tail) list.push(run);
      run.to = window.to;
      run.clipped = window.clipped;
    }
  }
  return runs;
}

/** Venues listed once: open now in the now row, otherwise in the row where they open. */
function rowRuns(runs, block, kind, now) {
  const picked = [];
  for (const list of runs.values()) {
    for (const run of list) {
      const hit =
        kind === "now"
          ? run.from <= now && run.to > now
          : run.from >= block.from && run.from < block.to;
      if (hit) picked.push(run);
    }
  }
  return picked.sort((x, y) => x.from - y.from || x.to - y.to);
}

function venueChip(run, kind, now) {
  const place = placeOf(run.code);
  const flag = flagEmojiFromCountryIso(inferCountryIsoFromListing(run.code));
  const mark = flag ? `<span class="tl-flag" aria-hidden="true">${flag}</span>` : "";
  const inTag =
    kind === "now" && run.from <= now
      ? ""
      : `<span class="tl-in">in ${esc(hourStamp(run.from))}</span> `;
  const outTag = run.clipped ? "" : `<span class="tl-out">out ${esc(hourStamp(run.to))}</span>`;
  return `<span class="tl-venue">${mark}${esc(place.country)} <span class="tl-code">${esc(run.code)}</span> ${inTag}${outTag}</span>`;
}

function placesLine(picked, kind, now) {
  if (!picked.length) return "";
  return `<span class="tl-places">${picked.map((run) => venueChip(run, kind, now)).join("")}</span>`;
}

/** What ends the block: which sessions stop, which start. */
function nextLine(block, next) {
  if (!next || next.from.getTime() !== block.to.getTime()) return "Then nothing is open.";
  const stop = block.sessions.filter((name) => !next.sessions.includes(name));
  const start = next.sessions.filter((name) => !block.sessions.includes(name));
  const bits = [];
  if (stop.length) bits.push(`${stop.join(" and ")} ${stop.length === 1 ? "closes" : "close"}`);
  if (start.length) bits.push(`${start.join(" and ")} ${start.length === 1 ? "opens" : "open"}`);
  return bits.length ? `Then ${bits.join(", ")}.` : "";
}

function timerHtml(role, at, prefix, ms) {
  return `<span class="tl-timer ${role}" data-timer="${role}" data-until="${esc(at.toISOString())}">${esc(prefix)} ${esc(leadTime(ms))}</span>`;
}

function rowHtml(block, next, kind, now, runs) {
  const venues = placesLine(rowRuns(runs, block, kind, now), kind, now);
  const carried = [...runs.values()]
    .flat()
    .filter((run) => run.from < block.from && run.to > block.from).length;
  const quiet =
    !venues && kind !== "now"
      ? `<p class="tl-line tl-venues"><span class="tl-change">Nothing new opens. ${carried} ${carried === 1 ? "venue stays" : "venues stay"} open from before.</span></p>`
      : "";
  const when =
    kind === "now"
      ? block.clipped
        ? ""
        : `until ${dayStamp(block.to)}`
      : block.clipped
        ? `from ${dayStamp(block.from)}`
        : `${dayStamp(block.from)} – ${hourStamp(block.to)}`;
  const timer =
    kind === "now"
      ? block.clipped
        ? ""
        : timerHtml("open", block.to, "Ends in", block.to - now)
      : timerHtml("wait", block.from, "Starts in", block.from - now);
  const span =
    kind === "now" || block.clipped
      ? ""
      : `<span class="tl-span">Lasts ${esc(leadTime(block.to - block.from))}</span>`;
  const then = block.clipped ? "" : nextLine(block, next);
  return `<li class="${kind}">
      <p class="tl-line">
        <span class="tl-kind">${esc(kind)}</span>
        <span class="tl-title">${esc(sessionTitle(block.sessions))}</span>
        ${timer}
        ${when ? `<span class="tl-clock">${when}</span>` : ""}
        ${span}
        ${then ? `<span class="tl-change">${esc(then)}</span>` : ""}
      </p>
      ${venues ? `<p class="tl-line tl-venues">${venues}</p>` : quiet}
    </li>`;
}

let timelineCache = { key: "", html: "" };

/**
 * What is open together now, and the next overlap blocks.
 * A row is one stretch where the same trading sessions (Asia-Pacific, EMEA, Americas) are open.
 * Each venue shows once per open run, in the row where it opens. A lunch break does not end a run.
 * Three rows stay on screen. The rest of the week opens under Show more.
 *
 * @param {Date} [now]
 */
export function renderExchangeTimeline(now = new Date()) {
  const key = String(Math.floor(now.getTime() / 60000));
  if (timelineCache.key === key) return timelineCache.html;
  const html = exchangeTimelineHtml(now);
  timelineCache = { key, html };
  return html;
}

function exchangeTimelineHtml(now) {
  const start = new Date(Math.floor(now.getTime() / STEP) * STEP);
  const windows = sweep(start, new Date(start.getTime() + HORIZON));
  const blocks = overlapBlocks(windows);
  const runs = venueRuns(windows);
  const index = blocks.findIndex((block) => now >= block.from && now < block.to);
  const upcoming = blocks.filter((block) => block.from > now);
  const rows = [];

  if (index >= 0) {
    rows.push(rowHtml(blocks[index], upcoming[0], "now", now, runs));
  } else {
    rows.push(
      `<li class="now"><p class="tl-line"><span class="tl-kind">now</span><span class="tl-change">Nothing is open.</span></p></li>`
    );
  }

  const room = Math.max(0, VISIBLE - rows.length);
  const shown = upcoming.slice(0, room);
  const rest = upcoming.slice(room);
  shown.forEach((block, offset) => {
    rows.push(rowHtml(block, upcoming[offset + 1], offset === 0 ? "soon" : "later", now, runs));
  });

  const more = rest
    .map((block, offset) => rowHtml(block, upcoming[room + offset + 1], "later", now, runs))
    .join("");
  const empty = shown.length
    ? ""
    : '<li class="later"><p class="tl-line"><span class="tl-kind">later</span><span class="tl-change">No session in the next 8 days.</span></p></li>';
  const all = more
    ? `<details class="tl-more"><summary><span class="shut">Show more</span><span class="open">Show less</span></summary><ol class="tl">${more}</ol></details>`
    : "";
  const hint =
    "A row is one overlap: the stretch while the same trading sessions (Asia-Pacific, EMEA, Americas) are open. Each venue shows once, in the row where it opens, with its closing time. Lunch breaks are not shown. The times use the clock on this computer.";

  return `<section class="timeline">
    <div class="panel-head">
      <h2>Exchanges</h2>
      <p class="clock-line"><span data-local-clock data-local-note="Each venue shows once, where it opens and when it closes.">Times follow your clock.</span><button type="button" class="hint" aria-label="${hint}" data-hint="${hint}">i</button></p>
    </div>
    <ol class="tl">${rows.join("")}${empty}</ol>
    ${all}
  </section>`;
}
