/**
 * Why the stocks scanner cycle is paused (`cycled_list_status.pauseReason`, shown in the admin
 * UI). One value per cause, so the scanner, the API and the UI compare the same string.
 */
export const CYCLE_PAUSE_REASON = Object.freeze({
  /** The day's EODHD credit is gone (402, or the planned credit spent); resumes at 00:00 UTC. */
  EODHD_DAILY_CREDIT:
    'EODHD daily API limit reached. Will resume at midnight UTC.',
});

/**
 * Whether a stored pause or stop reason is the EODHD daily-credit pause. Matches the current
 * text and the legacy stop text ("EODHD daily API limit...") written before the pause existed.
 * @param {string | null | undefined} reason
 */
export function isEodhdCreditPauseReason(reason) {
  return typeof reason === 'string' && reason.includes('EODHD daily API limit');
}
