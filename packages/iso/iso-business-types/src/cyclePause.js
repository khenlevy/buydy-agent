/**
 * Why the stocks scanner cycle is paused (`cycled_list_status.pauseReason`, shown in the admin
 * UI). One value per cause, so the scanner, the API and the UI compare the same string.
 */
export const CYCLE_PAUSE_REASON = Object.freeze({
  /** The day's EODHD credit is gone (402, or the planned credit spent); resumes at 00:00 UTC. */
  EODHD_DAILY_CREDIT:
    'EODHD daily API limit reached. Will resume at midnight UTC.',
  /** Paused from the admin Jobs page; only a manual resume lifts it. */
  MANUAL: 'Manually paused by user',
});

/**
 * The kind of pause a `cycled_list_status` document describes (`pauseKind` on the status read
 * model). The admin UI words its notice and controls by kind; the heal scan judges a pause by it.
 */
export const CYCLE_PAUSE_KIND = Object.freeze({
  /** Waiting for UTC midnight; the cycle continues by itself. */
  EODHD_CREDIT: 'eodhd_credit',
  /** Paused by a person; only Resume lifts it. */
  MANUAL: 'manual',
  /** Paused by a pause condition the scanner did not label. */
  OTHER: 'other',
});

/**
 * Whether a stored pause or stop reason is the EODHD daily-credit pause. Matches the current
 * text and the legacy stop text ("EODHD daily API limit...") written before the pause existed.
 * @param {string | null | undefined} reason
 */
export function isEodhdCreditPauseReason(reason) {
  return typeof reason === 'string' && reason.includes('EODHD daily API limit');
}

/**
 * @param {{ isPaused?: boolean, manualPause?: boolean, pauseReason?: string | null } | null | undefined} status
 * @returns {string | null} a CYCLE_PAUSE_KIND value, or null when the cycle is not paused
 */
export function resolveCyclePauseKind(status) {
  if (!status?.isPaused) return null;
  if (status.manualPause) return CYCLE_PAUSE_KIND.MANUAL;
  if (isEodhdCreditPauseReason(status.pauseReason)) {
    return CYCLE_PAUSE_KIND.EODHD_CREDIT;
  }
  return CYCLE_PAUSE_KIND.OTHER;
}
