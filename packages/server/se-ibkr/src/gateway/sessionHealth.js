import { writePersistedIbkrSafetyState } from "../safety/safetyStateFile.js";

/** Persist a healthy maintain probe; the adapter circuit reads `sessionHealthyAt` to clear `sessionLost`. */
export function markSessionHealthy(safetyPath, extra = {}) {
  const at = new Date().toISOString();
  writePersistedIbkrSafetyState(safetyPath, {
    lastMaintainReadyAt: at,
    sessionHealthyAt: at,
    ...extra,
  });
}
