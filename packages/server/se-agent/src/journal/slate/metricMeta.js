import { getMetricsForAPI, MIXED_DIRECTION_RANK_IDS } from "@buydy/iso-business-types";
import { metricPolarityById } from "@buydy/se-agent-gateway";
import { etfMetricMeta } from "../../research/researchCase.js";

const GROUP_PERCENTILE_PREFIXES = Object.freeze(["universe", "sector", "industry"]);

let metricMetaById;

/** Catalog name and unit per metric id; polarity comes from the gateway's one polarity map. */
function metricMetaMap() {
  if (metricMetaById) return metricMetaById;
  metricMetaById = new Map();
  const polarity = metricPolarityById();
  for (const metric of getMetricsForAPI()) {
    if (!metric?.id || metric.enabled === false) continue;
    metricMetaById.set(metric.id, {
      name: metric.displayName || metric.label || metric.id,
      higher: polarity.get(metric.id),
      unit: metric.unit || "",
    });
  }
  metricMetaById.set("lynchUpside", {
    name: "Lynch upside",
    higher: true,
    unit: "",
  });
  return metricMetaById;
}

/**
 * Polarity of a stored sector/industry rank of `baseId`. Stored ranks are raw ranks
 * (1 = highest value; prod 2V8.F D/E 0 stores 0 and the heatmap shows it as 1), so a
 * lower-is-better metric keeps its own polarity. An id outside the catalog reads as higher
 * is better. Null when the direction is mixed ({@link MIXED_DIRECTION_RANK_IDS}): such a
 * round is not scored.
 *
 * @param {string} baseId
 * @returns {boolean|null}
 */
export function peerRankHigherIsBetter(baseId) {
  if (MIXED_DIRECTION_RANK_IDS.includes(baseId)) return null;
  return metricPolarityById().get(baseId) ?? true;
}

/**
 * Display name and polarity for a sign key, or null when the catalog does not know it.
 * @param {string} id
 * @returns {{ name: string, higher: boolean|null, unit: string } | null}
 */
export function resolveMetricMeta(id) {
  const etf = etfMetricMeta(id);
  if (etf) return { ...etf, unit: "" };
  const map = metricMetaMap();
  for (const prefix of GROUP_PERCENTILE_PREFIXES) {
    if (!id.startsWith(`${prefix}:`)) continue;
    const baseId = id.slice(prefix.length + 1);
    const base = map.get(baseId);
    return {
      name: `${base?.name || baseId} ${prefix} percentile`,
      higher: peerRankHigherIsBetter(baseId),
      unit: "",
    };
  }
  return map.get(id) || null;
}
