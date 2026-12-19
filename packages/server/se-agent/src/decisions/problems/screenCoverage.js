import { metricLocator, storedNumber } from "./metricLocator.js";
import { problemRow, upper } from "./problemRow.js";

const SCREEN_GAP_CAP = 40;
const PRESENT_CAP = 400;

/** Peer scope -> layer word used in the missing-percentile sentence. */
const PEER_LAYER = Object.freeze({ industry: "industry", label: "label" });

function pushGap(state, locator, symbol, problem) {
  const id = `${symbol}:screen:${locator.path}`;
  if (state.seen.has(id)) return;
  state.seen.add(id);
  state.gaps.push(
    problemRow({
      symbol,
      decision: "screen",
      kind: "absent",
      locator,
      problem,
    })
  );
}

function noteCoverage(company, metricId, scope, state) {
  const symbol = upper(company?.symbol);
  if (!symbol || !metricId) return;
  const raw = metricLocator(metricId, scope === "label" ? "etf" : "raw");
  const peer = metricLocator(metricId, scope);
  const rawValue = storedNumber(company?.raw, metricId);
  const peerValue = storedNumber(company?.percentiles, metricId);
  if (rawValue != null) state.present.add(`${symbol}:${raw.path}`);
  if (peerValue != null) state.present.add(`${symbol}:${peer.path}`);
  if (state.present.size > PRESENT_CAP) return;
  if (state.gaps.length >= SCREEN_GAP_CAP) return;
  if (rawValue == null) {
    pushGap(state, raw, symbol, `Missing ${metricId} on ${symbol}. ${raw.path} is absent.`);
    return;
  }
  if (peerValue == null) {
    const layer = PEER_LAYER[scope] || "sector";
    pushGap(
      state,
      peer,
      symbol,
      `Missing ${layer} percentile for ${metricId} on ${symbol}. ${peer.path} is absent. Raw is stored.`
    );
  }
}

function listOf(value) {
  return Array.isArray(value) ? value : [];
}

/**
 * Absent raw values and absent percentiles on one heatmap slice.
 * @param {object} result tool result
 * @returns {{ gaps: Array<object>, present: string[] }}
 */
export function screenCoverage(result) {
  const state = { gaps: [], present: new Set(), seen: new Set() };
  const metrics = listOf(result?.metrics).filter(Boolean);
  const scope = result?.groupBy === "industry" ? "industry" : "sector";
  for (const company of listOf(result?.companies)) {
    for (const metricId of metrics) noteCoverage(company, metricId, scope, state);
  }
  for (const group of listOf(result?.groups)) {
    for (const member of listOf(group?.members)) {
      for (const metricId of metrics) noteCoverage(member, metricId, "label", state);
    }
  }
  return {
    gaps: state.gaps,
    present: [...state.present].slice(0, PRESENT_CAP),
  };
}
