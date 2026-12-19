import { etfHasAllLabels, etfHasNoneOfLabels, getEtfLabelById } from "../labels/etfLabelEngine.js";
import { resolveHeatmapBankMetricId, resolveHeatmapUiMetricId } from "./etfHeatmapMetrics.js";
import { ETF_PERCENTILE_UI_MIN_SAMPLE } from "./etfPercentileRules.js";

/**
 * @typedef {object} EtfHeatmapMember
 * @property {string} symbol
 * @property {string} name
 * @property {string|null} category
 * @property {string[]} labels
 */

/**
 * @typedef {object} EtfHeatmapCatalogEntry
 * @property {string} symbol
 * @property {string} [name]
 * @property {boolean|null} [isMajorIndexLike]
 */

function labelDisplayName(labelId) {
  const def = getEtfLabelById(labelId);
  return def?.displayName || def?.label || labelId;
}

/**
 * Group fundamentals rows into label members with universe filtering.
 * @param {object[]} fundamentalsDocs
 * @param {string[]} labelIds
 * @param {object} options
 * @param {Set<string>} options.activeSymbols
 * @param {Map<string, string>} options.nameBySymbol
 * @param {Map<string, EtfHeatmapCatalogEntry>} options.catalogBySymbol
 * @param {string[]} options.universeLabelIds
 * @param {string[]} [options.excludeUniverseLabelIds]
 * @returns {Map<string, EtfHeatmapMember[]>}
 */
export function groupFundamentalsByLabel(
  fundamentalsDocs,
  labelIds,
  { activeSymbols, nameBySymbol, catalogBySymbol, universeLabelIds, excludeUniverseLabelIds = [] }
) {
  const labelSet = new Set(labelIds);
  /** @type {Map<string, EtfHeatmapMember[]>} */
  const membersByLabel = new Map(labelIds.map((id) => [id, []]));

  for (const doc of fundamentalsDocs) {
    const symbol = doc.symbol;
    if (!activeSymbols.has(symbol)) continue;

    const labels = Array.isArray(doc.computedLabels) ? doc.computedLabels : [];
    const catalogEntry = catalogBySymbol.get(symbol) ?? null;
    if (universeLabelIds.length > 0 && !etfHasAllLabels(universeLabelIds, labels, catalogEntry)) {
      continue;
    }
    if (
      excludeUniverseLabelIds.length > 0 &&
      !etfHasNoneOfLabels(excludeUniverseLabelIds, labels, {
        fundamentalsDoc: doc,
        catalogEntry,
      })
    ) {
      continue;
    }

    const member = {
      symbol,
      name: nameBySymbol.get(symbol) || doc.fundamentals?.General?.Name || symbol,
      category: doc.fundamentals?.General?.Category ?? null,
      labels,
    };

    for (const labelId of labels) {
      if (labelSet.has(labelId)) {
        membersByLabel.get(labelId).push(member);
      }
    }
  }

  for (const members of membersByLabel.values()) {
    members.sort((a, b) => a.name.localeCompare(b.name));
  }

  return membersByLabel;
}

/**
 * @param {Array<{ symbol: string, metricId: string, value: number }>} docs
 * @returns {Map<string, Record<string, number>>}
 */
export function indexRawMetricsBySymbol(docs) {
  /** @type {Map<string, Record<string, number>>} */
  const bySymbol = new Map();
  for (const doc of docs) {
    const uiId = resolveHeatmapUiMetricId(doc.metricId);
    if (!uiId) continue;
    if (!bySymbol.has(doc.symbol)) bySymbol.set(doc.symbol, {});
    bySymbol.get(doc.symbol)[uiId] = doc.value;
  }
  return bySymbol;
}

/**
 * @param {Array<{ labelId: string, symbol: string, metricId: string, percentileScore: number }>} docs
 * @returns {Map<string, Record<string, number>>}
 */
export function indexPercentilesByLabelSymbol(docs) {
  /** @type {Map<string, Record<string, number>>} */
  const byKey = new Map();
  for (const doc of docs) {
    const uiId = resolveHeatmapUiMetricId(doc.metricId);
    if (!uiId) continue;
    const key = `${doc.labelId}:${doc.symbol}`;
    if (!byKey.has(key)) byKey.set(key, {});
    byKey.get(key)[uiId] = doc.percentileScore;
  }
  return byKey;
}

/**
 * @param {Array<{ labelId: string, metricId: string, mean?: number|null, nValid?: number, minSample?: number }>} docs
 * @returns {Map<string, { mean: number|null, nValid: number, minSample: number }>}
 */
export function indexAggregatesByLabelMetric(docs) {
  /** @type {Map<string, { mean: number|null, nValid: number, minSample: number }>} */
  const byKey = new Map();
  for (const doc of docs) {
    byKey.set(`${doc.labelId}:${doc.metricId}`, {
      mean: doc.mean ?? null,
      nValid: doc.nValid ?? 0,
      minSample: doc.minSample ?? ETF_PERCENTILE_UI_MIN_SAMPLE,
    });
  }
  return byKey;
}

function buildLabelMetricMaps(uiMetricIds, labelId, aggregatesByLabelMetric) {
  /** @type {Record<string, number|null>} */
  const averages = {};
  /** @type {Record<string, { nValid: number, minSample: number }>} */
  const sampleCounts = {};

  for (const uiMetricId of uiMetricIds) {
    const bankId = resolveHeatmapBankMetricId(uiMetricId);
    const agg = bankId ? aggregatesByLabelMetric.get(`${labelId}:${bankId}`) : null;
    averages[uiMetricId] = agg?.mean ?? null;
    sampleCounts[uiMetricId] = {
      nValid: agg?.nValid ?? 0,
      minSample: agg?.minSample ?? ETF_PERCENTILE_UI_MIN_SAMPLE,
    };
  }

  return { averages, sampleCounts };
}

/** When the label peer group is too small for ranks, raw-only cells satisfy onlyComplete. */
function labelMetricRequiresPercentile(sampleCounts, metricId) {
  const counts = sampleCounts?.[metricId];
  const nValid = counts?.nValid ?? 0;
  const minSample = counts?.minSample ?? ETF_PERCENTILE_UI_MIN_SAMPLE;
  return nValid >= minSample;
}

function childIsComplete(raw, percentiles, uiMetricIds, sampleCounts) {
  return uiMetricIds.every((id) => {
    if (typeof raw[id] !== "number") return false;
    if (!labelMetricRequiresPercentile(sampleCounts, id)) return true;
    return typeof percentiles[id] === "number";
  });
}

/**
 * Assemble heatmap label groups from preloaded maps (pure).
 * @param {object} input
 * @param {string[]} input.labelIds
 * @param {string[]} input.uiMetricIds
 * @param {Map<string, EtfHeatmapMember[]>} input.membersByLabel
 * @param {Map<string, Record<string, number>>} input.rawBySymbol
 * @param {Map<string, Record<string, number>>} input.percentilesByLabelSymbol
 * @param {Map<string, { mean: number|null, nValid: number, minSample: number }>} input.aggregatesByLabelMetric
 * @param {boolean} [input.onlyComplete]
 */
export function buildEtfHeatmapGroups({
  labelIds,
  uiMetricIds,
  membersByLabel,
  rawBySymbol,
  percentilesByLabelSymbol,
  aggregatesByLabelMetric,
  onlyComplete = false,
}) {
  /** @type {object[]} */
  const groups = [];

  for (const labelId of labelIds) {
    const members = membersByLabel.get(labelId) ?? [];
    if (members.length === 0) continue;

    const { averages, sampleCounts } = buildLabelMetricMaps(
      uiMetricIds,
      labelId,
      aggregatesByLabelMetric
    );
    const def = getEtfLabelById(labelId);

    const children = [];
    for (const member of members) {
      const raw = rawBySymbol.get(member.symbol) ?? {};
      const percentiles = percentilesByLabelSymbol.get(`${labelId}:${member.symbol}`) ?? {};

      if (onlyComplete && !childIsComplete(raw, percentiles, uiMetricIds, sampleCounts)) {
        continue;
      }

      children.push({
        id: `${labelId}:${member.symbol}`,
        symbol: member.symbol,
        name: member.name,
        category: member.category,
        labels: member.labels,
        raw,
        percentiles,
      });
    }

    if (children.length === 0) continue;

    groups.push({
      id: labelId,
      labelId,
      label: labelDisplayName(labelId),
      parentLabelId: def?.parentLabelId ?? null,
      subtitle: String(children.length),
      averages,
      sampleCounts,
      children,
    });
  }

  return groups;
}

/**
 * @param {object[]} groups
 */
export function summarizeEtfHeatmapGroups(groups) {
  return {
    labelCount: groups.length,
    etfCount: groups.reduce((sum, group) => sum + group.children.length, 0),
  };
}
