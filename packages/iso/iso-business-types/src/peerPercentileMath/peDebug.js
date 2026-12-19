// Opt-in P/E percentile tracing (`DEBUG_PE_MISSING=true`), safe in the browser.

const PE_DEBUG_METRIC = 'PriceToEarningsCurrent';

/**
 * This package also runs in the browser, where `process` does not exist,
 * so the check is guarded.
 */
export function isPeDebugEnabled() {
  return globalThis.process?.env?.DEBUG_PE_MISSING === 'true';
}

/**
 * Log a P/E trace line when tracing is on and the metric is P/E.
 * `buildMessage` runs only then; a missing `log` is a no-op.
 *
 * @param {Function|null|undefined} log
 * @param {string|null} metricName
 * @param {() => string} buildMessage
 */
export function logPeDebug(log, metricName, buildMessage) {
  if (metricName !== PE_DEBUG_METRIC || !isPeDebugEnabled()) return;
  log?.(buildMessage());
}
