/**
 * Percentile anchors for ETF side-by-side compare: which peer group each ETF is
 * ranked in. Pure and browser-safe; the API passes in label sizes and weights.
 *
 * - shared:   the most specific peer group every selected ETF belongs to, so all
 *             columns are ranked on one yardstick.
 * - sector:   each ETF's own broad sector group (Technology, Financials, ...), only
 *             when that sector is at least half of the fund. A broad index fund
 *             with 35% tech is not a tech fund.
 * - industry: each ETF's own industry / theme group (Semiconductors, Cybersecurity,
 *             Water, ...), the narrowest one it belongs to.
 *
 * Sector sub-labels (Software, Biotech, Hardware) are never used as anchors:
 * their rules are loose (any fund with 45% tech matches Software), so their
 * names would mislabel the peer group.
 *
 * No fallback: an ETF with no matching group gets `labelId: null` and a reason.
 */
import { getAllEtfLabels, getEtfLabelById } from "../labels/etfLabelEngine.js";
import { ETF_PERCENTILE_MIN_PEERS } from "../metrics/etfPercentileRules.js";
import {
  getProviderMetricBySourceId,
  getProviderMetricDefinition,
} from "../metrics/etfProviderMetrics.js";

export const ETF_COMPARE_ANCHORS = Object.freeze({
  SHARED: "shared",
  SECTOR: "sector",
  INDUSTRY: "industry",
});

export const ETF_COMPARE_DEFAULT_ANCHOR = ETF_COMPARE_ANCHORS.SHARED;

export const ETF_COMPARE_ANCHOR_OPTIONS = Object.freeze([
  {
    id: ETF_COMPARE_ANCHORS.SHARED,
    label: "Shared peers",
    description: "Every ETF ranked inside the narrowest group they all belong to.",
  },
  {
    id: ETF_COMPARE_ANCHORS.SECTOR,
    label: "Sector peers",
    description: "Each ETF ranked against funds in its own sector.",
  },
  {
    id: ETF_COMPARE_ANCHORS.INDUSTRY,
    label: "Industry peers",
    description: "Each ETF ranked against funds in its own industry or theme.",
  },
]);

/** Reason codes when an ETF has no group for the chosen anchor. */
export const ETF_COMPARE_ANCHOR_NULL_REASONS = Object.freeze({
  NO_SECTOR_GROUP: "NO_SECTOR_GROUP",
  NO_INDUSTRY_GROUP: "NO_INDUSTRY_GROUP",
  NO_SHARED_GROUP: "NO_SHARED_GROUP",
});

const SECTOR_ROOT = "sector";
const INDUSTRY_ROOT = "theme";

/** etf_metrics stores sector weights as fractions (0.5 = 50%). */
export const ETF_COMPARE_SECTOR_MIN_WEIGHT = 0.5;
/** Issuer groups (all Vanguard funds) are not a fair peer set for performance. */
const SHARED_EXCLUDED_ROOTS = new Set(["issuer"]);
/** Tie-break: narrower kinds of group first. */
const SHARED_ROOT_PRIORITY = [
  "theme",
  "sector",
  "index-benchmark",
  "bond-type",
  "style",
  "strategy",
  "cap-size",
  "asset-class",
  "geography",
];

/** @param {string|null|undefined} anchor */
export function normalizeEtfCompareAnchor(anchor) {
  const values = Object.values(ETF_COMPARE_ANCHORS);
  return values.includes(anchor) ? anchor : ETF_COMPARE_DEFAULT_ANCHOR;
}

/**
 * Peer-group label for an id, or null for roots, sector sub-labels, unknown ids
 * and tiny groups.
 * @param {string} labelId
 * @param {Map<string, number>} labelSizes
 */
function peerLabel(labelId, labelSizes) {
  const def = getEtfLabelById(labelId);
  if (!def || !def.parentLabelId) return null;
  if (def.parentLabelId === SECTOR_ROOT && !isBroadSectorLabel(labelId)) return null;
  const size = labelSizes.get(labelId) ?? 0;
  if (size < ETF_PERCENTILE_MIN_PEERS) return null;
  return { labelId, name: def.displayName, rootId: def.parentLabelId, size };
}

/**
 * The sector-weight metric a sector label is matched on (etfTechnologyWeight, ...).
 * Derived from the label's own match rules, so there is no second mapping to keep.
 * @param {string} labelId
 */
export function sectorWeightMetricIdForLabel(labelId) {
  const def = getEtfLabelById(labelId);
  if (def?.parentLabelId !== SECTOR_ROOT) return null;
  const rule = (def.matchRules || []).find((r) => /Weight$/.test(String(r.field || "")));
  return rule ? rule.field : null;
}

function sectorWeightRuleThreshold(labelId) {
  const field = sectorWeightMetricIdForLabel(labelId);
  const rule = getEtfLabelById(labelId)?.matchRules?.find((r) => r.field === field);
  return field && typeof rule?.value === "number" ? { field, value: rule.value } : null;
}

/**
 * Broad sector labels: the loosest weight rule on each sector-weight field
 * (Technology at 30%, not Software at 45%). Derived from the label rules.
 */
const BROAD_SECTOR_LABEL_IDS = (() => {
  const minByField = new Map();
  const rules = getAllEtfLabels()
    .filter((l) => l.parentLabelId === SECTOR_ROOT)
    .map((l) => ({ labelId: l.id, rule: sectorWeightRuleThreshold(l.id) }))
    .filter((x) => x.rule);
  for (const { rule } of rules) {
    const prev = minByField.get(rule.field);
    if (prev == null || rule.value < prev) minByField.set(rule.field, rule.value);
  }
  return new Set(
    rules.filter(({ rule }) => rule.value === minByField.get(rule.field)).map((x) => x.labelId)
  );
})();

/** @param {string} labelId */
export function isBroadSectorLabel(labelId) {
  return BROAD_SECTOR_LABEL_IDS.has(labelId);
}

/** All sector-weight metric ids, so the API can load them in one query. */
export function sectorWeightMetricIdsForLabels(labelIds) {
  return [...new Set(labelIds.map((id) => sectorWeightMetricIdForLabel(id)).filter(Boolean))];
}

/** Bank ids (provider:etfTechnologyWeight, ...) to load from etf_metrics for the sector anchor. */
export function sectorWeightBankMetricIdsForLabels(labelIds) {
  return sectorWeightMetricIdsForLabels(labelIds)
    .map((id) => getProviderMetricBySourceId(id)?.metricId)
    .filter(Boolean);
}

/**
 * Shape loaded rows into the `etfs` input of resolveEtfCompareAnchors.
 * Weights are keyed by the label match-rule field (etfTechnologyWeight).
 *
 * @param {{
 *   symbols: string[],
 *   labelsBySymbol: Map<string, string[]>,
 *   weightRows?: { symbol: string, metricId: string, value: number|null }[],
 * }} input
 */
export function buildEtfCompareAnchorInputs({ symbols, labelsBySymbol, weightRows = [] }) {
  const weightsBySymbol = new Map();
  for (const row of weightRows) {
    const field = getProviderMetricDefinition(row.metricId)?.sourceMetricId;
    if (!field || typeof row.value !== "number" || !Number.isFinite(row.value)) continue;
    if (!weightsBySymbol.has(row.symbol)) weightsBySymbol.set(row.symbol, {});
    weightsBySymbol.get(row.symbol)[field] = row.value;
  }
  return symbols.map((symbol) => ({
    symbol,
    labelIds: labelsBySymbol.get(symbol) ?? [],
    weights: weightsBySymbol.get(symbol) ?? {},
  }));
}

function rootRank(rootId) {
  const i = SHARED_ROOT_PRIORITY.indexOf(rootId);
  return i === -1 ? SHARED_ROOT_PRIORITY.length : i;
}

function bySpecificity(a, b) {
  return (
    a.size - b.size || rootRank(a.rootId) - rootRank(b.rootId) || a.labelId.localeCompare(b.labelId)
  );
}

function pickSector(etf, labelSizes) {
  const weightOf = (labelId) => {
    const w = etf.weights?.[sectorWeightMetricIdForLabel(labelId)];
    return typeof w === "number" && Number.isFinite(w) ? w : null;
  };
  const candidates = etf.labelIds
    .map((id) => peerLabel(id, labelSizes))
    .filter((l) => l && l.rootId === SECTOR_ROOT)
    .map((l) => ({ label: l, weight: weightOf(l.labelId) }))
    .filter((c) => c.weight != null && c.weight >= ETF_COMPARE_SECTOR_MIN_WEIGHT);
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.weight - a.weight || bySpecificity(a.label, b.label));
  return candidates[0].label;
}

function pickIndustry(etf, labelSizes) {
  const candidates = etf.labelIds
    .map((id) => peerLabel(id, labelSizes))
    .filter((l) => l && l.rootId === INDUSTRY_ROOT);
  return candidates.sort(bySpecificity)[0] ?? null;
}

function pickShared(etfs, labelSizes) {
  if (!etfs.length) return null;
  const [first, ...rest] = etfs;
  const shared = first.labelIds.filter((id) => rest.every((e) => e.labelIds.includes(id)));
  const candidates = shared
    .map((id) => peerLabel(id, labelSizes))
    .filter((l) => l && !SHARED_EXCLUDED_ROOTS.has(l.rootId));
  return candidates.sort(bySpecificity)[0] ?? null;
}

/**
 * @param {{
 *   anchor: string,
 *   etfs: { symbol: string, labelIds: string[], weights?: Record<string, number|null> }[],
 *   labelSizes: Map<string, number>,
 * }} input
 * @returns {Map<string, { labelId: string|null, name: string|null, rootId: string|null, size: number|null, nullReason: string|null }>}
 */
export function resolveEtfCompareAnchors({ anchor, etfs, labelSizes }) {
  const mode = normalizeEtfCompareAnchor(anchor);
  const out = new Map();
  const empty = (nullReason) => ({
    labelId: null,
    name: null,
    rootId: null,
    size: null,
    nullReason,
  });

  if (mode === ETF_COMPARE_ANCHORS.SHARED) {
    const group = pickShared(etfs, labelSizes);
    for (const etf of etfs) {
      out.set(
        etf.symbol,
        group
          ? { ...group, nullReason: null }
          : empty(ETF_COMPARE_ANCHOR_NULL_REASONS.NO_SHARED_GROUP)
      );
    }
    return out;
  }

  for (const etf of etfs) {
    const group =
      mode === ETF_COMPARE_ANCHORS.SECTOR
        ? pickSector(etf, labelSizes)
        : pickIndustry(etf, labelSizes);
    const reason =
      mode === ETF_COMPARE_ANCHORS.SECTOR
        ? ETF_COMPARE_ANCHOR_NULL_REASONS.NO_SECTOR_GROUP
        : ETF_COMPARE_ANCHOR_NULL_REASONS.NO_INDUSTRY_GROUP;
    out.set(etf.symbol, group ? { ...group, nullReason: null } : empty(reason));
  }
  return out;
}
