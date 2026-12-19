import { ETF_METRICS_V1_0 } from "./etfMetricBankConstants.js";
import {
  bothNullOrBothNumeric,
  isUsableMetricValue,
  nullReasonInSet,
  nullReasonsEqual,
  valuesEqualWithinTolerance,
} from "./etfMetricCompare.js";
import {
  ETF_BENCHMARK_NULL_REASON_GROUPS,
  ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS,
  ETF_METRIC_DEPENDENCY_RULES,
  ETF_METRIC_DUPLICATE_PAIRS,
  ETF_METRIC_VERIFICATION_RULE_KINDS,
} from "./etfMetricVerificationRules.js";

/**
 * @typedef {Object} EtfMetricSnapshotEntry
 * @property {string} metricId
 * @property {number|null} value
 * @property {string|null} nullReason
 * @property {string|null} [calculationVersion]
 */

/**
 * @typedef {Object} EtfMetricVerificationViolation
 * @property {string} ruleId
 * @property {string} kind
 * @property {string} message
 * @property {string} [symbol]
 * @property {Record<string, unknown>} [details]
 */

/**
 * @param {Array<{ metricId: string, value?: number|null, nullReason?: string|null, calculationVersion?: string|null }>} results
 * @returns {Map<string, EtfMetricSnapshotEntry>}
 */
export function buildMetricSnapshot(results) {
  const snapshot = new Map();
  if (!Array.isArray(results)) return snapshot;

  for (const row of results) {
    if (!row?.metricId) continue;
    snapshot.set(row.metricId, {
      metricId: row.metricId,
      value: row.value ?? null,
      nullReason: row.nullReason ?? (row.value != null ? null : "MISSING_INPUT"),
      calculationVersion: row.calculationVersion ?? null,
    });
  }
  return snapshot;
}

/**
 * @param {Map<string, EtfMetricSnapshotEntry>|Record<string, EtfMetricSnapshotEntry>} snapshot
 * @param {string} metricId
 */
export function getSnapshotEntry(snapshot, metricId) {
  if (snapshot instanceof Map) return snapshot.get(metricId) ?? null;
  return snapshot[metricId] ?? null;
}

function benchmarkReasonsCoherent(entries) {
  const reasons = entries.map(
    (e) => e?.nullReason ?? (isUsableMetricValue(e?.value) ? null : "MISSING_INPUT")
  );
  const hasValue = entries.some((e) => isUsableMetricValue(e?.value));
  if (hasValue) {
    return entries.every((e) => isUsableMetricValue(e?.value));
  }

  const uniqueReasons = new Set(reasons.map((r) => r ?? "VALUE"));
  if (uniqueReasons.size <= 1) return true;

  for (const group of ETF_BENCHMARK_NULL_REASON_GROUPS) {
    const groupSet = new Set(group);
    if ([...uniqueReasons].every((r) => groupSet.has(r))) return true;
  }

  return false;
}

/**
 * @param {Map<string, EtfMetricSnapshotEntry>|Record<string, EtfMetricSnapshotEntry>} snapshot
 * @param {{ symbol?: string, expectedVersion?: string }} [options]
 * @returns {EtfMetricVerificationViolation[]}
 */
export function verifyMetricSnapshot(snapshot, options = {}) {
  const violations = [];
  const symbol = options.symbol ?? null;
  const expectedVersion = options.expectedVersion ?? ETF_METRICS_V1_0;

  for (const pair of ETF_METRIC_DUPLICATE_PAIRS) {
    const a = getSnapshotEntry(snapshot, pair.metricA);
    const b = getSnapshotEntry(snapshot, pair.metricB);
    if (!a || !b) continue;

    if (!bothNullOrBothNumeric(a.value, b.value)) {
      violations.push({
        ruleId: pair.id,
        kind: ETF_METRIC_VERIFICATION_RULE_KINDS.DUPLICATE_PAIR,
        message: `${pair.metricA} and ${pair.metricB} disagree on presence (one null, one numeric)`,
        symbol,
        details: {
          metricA: pair.metricA,
          metricB: pair.metricB,
          valueA: a.value,
          valueB: b.value,
          nullReasonA: a.nullReason,
          nullReasonB: b.nullReason,
        },
      });
      continue;
    }

    if (!isUsableMetricValue(a.value) || !isUsableMetricValue(b.value)) continue;

    if (
      !valuesEqualWithinTolerance(a.value, b.value, {
        absoluteTolerance: pair.absoluteTolerance,
        relativeTolerance: pair.relativeTolerance,
      })
    ) {
      violations.push({
        ruleId: pair.id,
        kind: ETF_METRIC_VERIFICATION_RULE_KINDS.DUPLICATE_PAIR,
        message: `${pair.metricA} (${a.value}) != ${pair.metricB} (${b.value}) beyond tolerance`,
        symbol,
        details: {
          metricA: pair.metricA,
          metricB: pair.metricB,
          valueA: a.value,
          valueB: b.value,
          absoluteTolerance: pair.absoluteTolerance,
          relativeTolerance: pair.relativeTolerance,
          description: pair.description,
        },
      });
    }
  }

  for (const rule of ETF_METRIC_DEPENDENCY_RULES) {
    const when = getSnapshotEntry(snapshot, rule.whenPresent);
    const requires = getSnapshotEntry(snapshot, rule.requiresPresent);
    if (!when || !requires) continue;
    if (!isUsableMetricValue(when.value)) continue;
    if (isUsableMetricValue(requires.value)) continue;

    violations.push({
      ruleId: rule.id,
      kind: ETF_METRIC_VERIFICATION_RULE_KINDS.DEPENDENCY,
      message: `${rule.whenPresent} has value but ${rule.requiresPresent} is null (${requires.nullReason})`,
      symbol,
      details: {
        whenPresent: rule.whenPresent,
        requiresPresent: rule.requiresPresent,
        whenValue: when.value,
        requiresNullReason: requires.nullReason,
      },
    });
  }

  const benchmarkEntries = ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS.map((id) =>
    getSnapshotEntry(snapshot, id)
  ).filter(Boolean);

  if (benchmarkEntries.length === ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS.length) {
    if (!benchmarkReasonsCoherent(benchmarkEntries)) {
      violations.push({
        ruleId: "benchmark_return_series_coherence",
        kind: ETF_METRIC_VERIFICATION_RULE_KINDS.BENCHMARK_COHERENCE,
        message: "Benchmark return-series metrics have inconsistent null/value state",
        symbol,
        details: {
          metrics: ETF_BENCHMARK_RETURN_SERIES_METRIC_IDS.map((id) => {
            const e = getSnapshotEntry(snapshot, id);
            return { metricId: id, value: e?.value ?? null, nullReason: e?.nullReason ?? null };
          }),
        },
      });
    }
  }

  if (expectedVersion) {
    for (const entry of snapshot instanceof Map ? snapshot.values() : Object.values(snapshot)) {
      if (!entry?.calculationVersion) continue;
      if (entry.calculationVersion === expectedVersion) continue;
      violations.push({
        ruleId: "stale_calculation_version",
        kind: ETF_METRIC_VERIFICATION_RULE_KINDS.STALE_VERSION,
        message: `${entry.metricId} has calculationVersion ${entry.calculationVersion} (expected ${expectedVersion})`,
        symbol,
        details: {
          metricId: entry.metricId,
          calculationVersion: entry.calculationVersion,
          expectedVersion,
        },
      });
    }
  }

  return violations;
}

/**
 * @param {Array<{ metricId: string, value?: number|null, nullReason?: string|null, calculationVersion?: string|null }>} results
 * @param {{ symbol?: string, expectedVersion?: string }} [options]
 */
export function verifyMetricResults(results, options = {}) {
  return verifyMetricSnapshot(buildMetricSnapshot(results), options);
}

/**
 * @param {EtfMetricVerificationViolation[]} violations
 */
export function summarizeVerificationViolations(violations) {
  const byKind = {};
  const byRule = {};
  for (const v of violations) {
    byKind[v.kind] = (byKind[v.kind] || 0) + 1;
    byRule[v.ruleId] = (byRule[v.ruleId] || 0) + 1;
  }
  return {
    total: violations.length,
    byKind,
    byRule,
  };
}

/**
 * @param {string|null|undefined} reasonA
 * @param {string|null|undefined} reasonB
 * @param {Set<string>|string[]} equivalentReasons
 */
export function nullReasonsEquivalent(reasonA, reasonB, equivalentReasons) {
  if (nullReasonsEqual(reasonA, reasonB)) return true;
  return nullReasonInSet(reasonA, equivalentReasons) && nullReasonInSet(reasonB, equivalentReasons);
}
