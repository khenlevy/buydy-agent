/**
 * Shadow record of every seat change on the board (picks.json): one JSONL line per name that
 * took or lost a seat, with the latest snapshot composite beside it. Recorded only; nothing reads
 * it to decide. A failure is logged and never reaches the caller.
 */
import path from "node:path";
import logger from "@buydy/se-logger";
import { appendJsonl, capJsonl, readMarketShadowComposites, seatChanges } from "@buydy/se-agent";

const SEAT_SHADOW_MAX_BYTES = 2 * 1024 * 1024;

export const SEAT_SHADOW_FILE = "seat-changes-shadow.jsonl";

function signOf(row, id) {
  const n = Number(row?.signs?.[id]);
  return Number.isFinite(n) ? n : null;
}

/** JSONL lines for one board write (pure). */
export function seatShadowLines(changes, { before, after, composites, at }) {
  const rowBySymbol = new Map(
    [...(before || []), ...(after || [])].map((row) => [
      String(row?.symbol || "").toUpperCase(),
      row,
    ])
  );
  return changes.map(({ symbol, change }) => {
    const row = rowBySymbol.get(symbol);
    return JSON.stringify({
      at,
      symbol,
      change,
      dcfUpside: signOf(row, "ValuationDCF_Upside"),
      score: Number.isFinite(Number(row?.score)) ? Number(row.score) : null,
      composite: composites.get(symbol) ?? null,
    });
  });
}

/**
 * @param {{ before: object[], after: object[], dir: string, at?: string, readComposites?: Function }} input
 * @returns {Promise<number>} lines written
 */
export async function recordSeatChangeShadow({
  before,
  after,
  dir,
  at = new Date().toISOString(),
  readComposites = readMarketShadowComposites,
}) {
  const changes = seatChanges(before, after);
  if (!changes.length) return 0;
  try {
    const composites = await readComposites(changes.map((c) => c.symbol));
    const lines = seatShadowLines(changes, { before, after, composites, at });
    const file = path.join(dir, SEAT_SHADOW_FILE);
    appendJsonl(
      file,
      lines.map((line) => JSON.parse(line))
    );
    capJsonl(file, SEAT_SHADOW_MAX_BYTES);
    return lines.length;
  } catch (error) {
    logger.warn("seat change shadow not recorded; the board write itself is unaffected", {
      action: "seatChangeShadowFailed",
      reason: "seat_shadow_write_failed",
      symbols: changes.map((c) => c.symbol).slice(0, 20),
      error: error?.message || String(error),
    });
    return 0;
  }
}
