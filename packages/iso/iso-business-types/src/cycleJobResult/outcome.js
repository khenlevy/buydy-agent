/** Cycle job outcome values persisted on job results. */

export const CYCLE_JOB_OUTCOME = Object.freeze({
  SUCCESS: 'success',
  DEGRADED: 'degraded',
});

/** True for a non-null object result (the only shape the degraded rules read). */
export function isResultObject(result) {
  return Boolean(result) && typeof result === 'object';
}
