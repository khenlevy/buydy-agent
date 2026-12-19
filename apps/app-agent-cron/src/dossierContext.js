import { journalGuardLines } from "@buydy/se-agent";
import { headlineIndexForExchange, indexRegimeLine } from "@buydy/se-index-catalog";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function hasLine(lines, label) {
  return lines.some(
    (line) => String(line).startsWith(`${label}:`) || String(line).startsWith(`${label} `)
  );
}

/**
 * Dossier block 2. Stored index lines stay first. Shock, regime, and the
 * 30-day journal guard are appended.
 *
 * @param {object|null|undefined} doc
 * @param {{ indexSnapshot?: object|null, journalEntries?: object[] }} [extras]
 */
export function composeDossierBlock(doc, extras = {}) {
  const lines = Array.isArray(doc?.dossierLines) ? [...doc.dossierLines] : [];
  if (!hasLine(lines, "SectorBreadth1W") && doc?.sectorBreadth1W != null) {
    lines.push(`SectorBreadth1W: ${doc.sectorBreadth1W}`);
  }
  if (!hasLine(lines, "extremeDailyShock") && doc?.extremeDailyShock != null) {
    lines.push(`extremeDailyShock: ${doc.extremeDailyShock === true}`);
  }
  lines.push(indexRegimeLine(extras.indexSnapshot));
  lines.push(
    ...journalGuardLines(extras.journalEntries, {
      symbol: doc?.symbol,
      industry: doc?.industry,
    })
  );
  return lines;
}

export function journalSince(now = new Date()) {
  return new Date(now.getTime() - THIRTY_DAYS_MS);
}

/**
 * Stored headline index for this listing market. A miss leaves the regime unloaded.
 *
 * @param {{ collection: Function }|null|undefined} db
 * @param {string} exchange
 */
export async function loadIndexSnapshot(db, exchange) {
  const headline = headlineIndexForExchange(exchange);
  if (!headline || !db || typeof db.collection !== "function") return null;
  try {
    const stored = await db
      .collection("tracked_indexes")
      .findOne({ symbol: headline.symbol }, { projection: { symbol: 1, touched: 1 } });
    if (!stored) return null;
    return {
      symbol: stored.symbol || headline.symbol,
      touched: stored.touched || null,
      nearLows: stored.touched ? [stored.touched] : [],
    };
  } catch {
    return null;
  }
}
