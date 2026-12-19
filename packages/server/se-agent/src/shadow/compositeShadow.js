/**
 * Shadow composite score: the latest daily snapshot's composite (scanner job
 * syncMetricsSnapshots) copied next to a research decision or a seat change.
 * Recorded only. No decision, gate, rank or size reads it.
 */
import logger from "@buydy/se-logger";

export const METRICS_SNAPSHOTS = "metrics_snapshots";

/** Snapshot fields a shadow copy keeps. */
function toShadow(row) {
  if (!row) return null;
  return {
    date: row.date ?? null,
    score: row.composite?.score ?? null,
    set: row.composite?.set ?? null,
    groups: row.composite?.groups ?? null,
    reason: row.composite?.reason ?? null,
    dcfUpside: row.dcf?.upside ?? null,
  };
}

function upperSymbols(symbols) {
  return [
    ...new Set(
      (Array.isArray(symbols) ? symbols : [])
        .map((symbol) =>
          String(symbol || "")
            .trim()
            .toUpperCase()
        )
        .filter(Boolean)
    ),
  ];
}

/**
 * Latest snapshot composite per symbol. A symbol with no snapshot maps to null. A read failure
 * is logged and maps every symbol to null: a shadow field must never stop the trader.
 *
 * @param {import("mongodb").Db} database
 * @param {string[]} symbols
 * @returns {Promise<Map<string, object|null>>}
 */
export async function readShadowComposites(database, symbols) {
  const wanted = upperSymbols(symbols);
  const out = new Map(wanted.map((symbol) => [symbol, null]));
  if (!wanted.length || !database) return out;
  try {
    const rows = await database
      .collection(METRICS_SNAPSHOTS)
      .find(
        { symbol: { $in: wanted } },
        { projection: { symbol: 1, date: 1, composite: 1, "dcf.upside": 1 } }
      )
      .sort({ date: -1 })
      .limit(wanted.length * 3)
      .toArray();
    for (const row of rows) {
      if (out.get(row.symbol) == null) out.set(row.symbol, toShadow(row));
    }
  } catch (error) {
    logger.warn("shadow composite not read; the record keeps a null composite", {
      action: "shadowCompositeReadFailed",
      reason: "shadow_composite_read_failed",
      symbols: wanted.slice(0, 20),
      error: error?.message || String(error),
    });
  }
  return out;
}

/** The same docs with `shadow.composite` set from `composites` (never mutates). */
export function withShadowComposite(docs, composites) {
  return (docs || []).map((doc) => {
    const symbol = String(doc?.symbol || "").toUpperCase();
    return {
      ...doc,
      shadow: { ...(doc?.shadow || {}), composite: composites.get(symbol) ?? null },
    };
  });
}

/**
 * Names that took a seat and names that lost one between two boards.
 * @returns {Array<{ symbol: string, change: "seated"|"unseated" }>}
 */
export function seatChanges(beforeRows, afterRows) {
  const symbolsOf = (rows) => new Set(upperSymbols((rows || []).map((row) => row?.symbol)));
  const before = symbolsOf(beforeRows);
  const after = symbolsOf(afterRows);
  return [
    ...[...after].filter((s) => !before.has(s)).map((symbol) => ({ symbol, change: "seated" })),
    ...[...before].filter((s) => !after.has(s)).map((symbol) => ({ symbol, change: "unseated" })),
  ];
}
