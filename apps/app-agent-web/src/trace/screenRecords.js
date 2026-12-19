/**
 * Read the stored stock/ETF screen out of tool records: listed names,
 * the open-market census, and the matched count.
 */

const ETF_SCREEN_TOOLS = ["screen_etf_heatmap", "screen_etfs"];
const STOCK_SCREEN_TOOLS = ["screen_stocks_heatmap"];
const SYMBOL_SHAPE = /^[A-Z0-9][A-Z0-9.-]*\.[A-Z0-9]{1,6}$/;
const PERCENTILE_ORDER = "Percentile order:";
const PERCENTILE_ORDER_END =
  /\.\s+(?:Open now|Open for a buy|No known-open|No market on this list|Quick pass|Research )/;

/** @param {'stock'|'etf'} family */
export function screenTools(family) {
  return family === "etf" ? ETF_SCREEN_TOOLS : STOCK_SCREEN_TOOLS;
}

/** Upper-cased `listedSymbols` the screen stored, or []. */
export function listedField(screen) {
  return Array.isArray(screen?.listedSymbols)
    ? screen.listedSymbols.map((symbol) => String(symbol).toUpperCase()).filter(Boolean)
    : [];
}

/** Listed names, else the dotted symbols of the summary's percentile order. */
export function screenSymbols(screen) {
  const listed = listedField(screen);
  if (listed.length) return listed;
  const summary = String(screen?.summary || "");
  const start = summary.indexOf(PERCENTILE_ORDER);
  if (start < 0) return [];
  const body = summary.slice(start + PERCENTILE_ORDER.length);
  const stop = body.search(PERCENTILE_ORDER_END);
  const chunk = stop >= 0 ? body.slice(0, stop) : body;
  return chunk
    .split(",")
    .map((part) => part.trim().split(/\s+/)[0])
    .filter((symbol) => SYMBOL_SHAPE.test(symbol));
}

/** "Quick pass over open markets: AS 15, JSE 59" is the real open-market census. */
export function parseOpenSweep(summary) {
  const text = String(summary || "");
  const match = text.match(/Quick pass over open markets:\s*([^.]+)/);
  if (!match) return [];
  const rows = [];
  for (const part of match[1].split(",")) {
    const bits = part.trim().split(/\s+/);
    if (bits.length < 2) continue;
    const count = Number(bits[bits.length - 1]);
    const exchange = bits.slice(0, -1).join(" ").toUpperCase();
    if (!exchange || !Number.isFinite(count)) continue;
    rows.push({ exchange, count });
  }
  return rows;
}

/** "Screen matched N" / "ETF screen matched N" from a summary, or null. */
export function matchedFromSummary(summary, family) {
  const text = String(summary || "");
  const pattern = family === "etf" ? /ETF screen matched (\d+)/ : /Screen matched (\d+)/;
  const match = text.match(pattern);
  return match ? Number(match[1]) : null;
}

function screenHasContent(rec, family) {
  return (
    listedField(rec).length > 0 ||
    parseOpenSweep(rec?.summary).length > 0 ||
    matchedFromSummary(rec?.summary, family) != null ||
    screenSymbols(rec).length > 0
  );
}

/** Newest successful screen of this family that carries names or counts, else the newest one. */
export function latestScreen(records, family) {
  const names = new Set(screenTools(family));
  const hits = [...records]
    .reverse()
    .filter((rec) => rec?.kind === "tool" && names.has(rec?.name) && rec?.ok !== false);
  return hits.find((rec) => screenHasContent(rec, family)) || hits[0] || null;
}

/** Records of the pass still in flight (from its cycle_start), or [] when the newest pass ended. */
export function openCycleRecords(records) {
  for (let i = records.length - 1; i >= 0; i -= 1) {
    const kind = records[i]?.kind;
    if (kind === "cycle" || kind === "cycle_failed") return [];
    if (kind === "cycle_start") return records.slice(i);
  }
  return [];
}
