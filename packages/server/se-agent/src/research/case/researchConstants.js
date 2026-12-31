export const RESEARCH_OUTCOMES = Object.freeze(["QUALIFIED", "REJECTED", "DEFERRED", "ERROR"]);

export const EVIDENCE_STATES = Object.freeze([
  "OBSERVED",
  "NOT_APPLICABLE",
  "NOT_AVAILABLE",
  "UNREADABLE",
  "STALE",
  "FAILED_TRANSIENT",
  "NOT_FETCHED",
]);

export const RESEARCH_BUDGET = Object.freeze({
  maxBuydyCalls: 10,
  maxPasses: 2,
  maxAgeMs: 15 * 60 * 1000,
  /** While the name's own market is open, move on so the scan can reach the next open name. */
  openScanMs: 6 * 60 * 1000,
  cooldownMs: 24 * 60 * 60 * 1000,
  screenFreshMs: 6 * 60 * 60 * 1000,
  /** A saved deep dive or filing read older than this is read again before it is judged. */
  readingReuseMs: 6 * 60 * 60 * 1000,
  /** A new pass reuses a screen this young unless a market opened since. */
  screenReuseMs: 30 * 60 * 1000,
});
