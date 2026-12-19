import { upperText } from "../../shared/text.js";

/**
 * Append heatmap companies not yet in `seen`, mutating `seen` and `out`.
 * @returns {number} rows added this batch
 */
export function appendUniqueHeatmapCompanies(batch, seen, out) {
  let added = 0;
  for (const company of batch) {
    const symbol = upperText(company?.symbol);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);
    out.push(company);
    added += 1;
  }
  return added;
}
