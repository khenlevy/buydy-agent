/**
 * Manual control of the stocks scanner cycle from the admin Jobs page. The API does not run
 * the cycle, so it records a request on `cycled_list_status.controlRequest`; the scanner polls
 * the document, applies the action to its own list and clears the request.
 */
export const CYCLE_CONTROL_ACTION = Object.freeze({
  /** Pause the list by hand; only a resume lifts it (no midnight auto-resume). */
  PAUSE: 'pause',
  /** Lift a manual or credit pause, or restart a stopped list at its first unfinished job. */
  RESUME: 'resume',
});

/** How long the scanner may take to pick a request up (its poll interval). */
export const CYCLE_CONTROL_POLL_MS = 5000;

/** @param {unknown} action */
export function isCycleControlAction(action) {
  return Object.values(CYCLE_CONTROL_ACTION).includes(action);
}
