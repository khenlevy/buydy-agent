/**
 * Fires the adapter's optional `onUnauthorized` callback once per burst of 401/403s,
 * without blocking or failing the request that saw the 401.
 *
 * @param {(() => unknown) | null} onUnauthorized
 * @param {{ warn?: Function }} logger
 */
export function createUnauthorizedNotifier(onUnauthorized, logger) {
  let notified = false;

  function notify() {
    if (!onUnauthorized || notified) return;
    notified = true;
    Promise.resolve()
      .then(() => onUnauthorized())
      .catch((error) => {
        // The callback is a best-effort recovery hook; a failure must not become an
        // unhandled rejection (which would crash the trader process).
        logger?.warn?.("[ibkr] onUnauthorized callback failed", {
          action: "ibkrOnUnauthorizedFailed",
          reason: "on_unauthorized_callback_failed",
          error: error?.message || String(error),
        });
      })
      .finally(() => {
        notified = false;
      });
  }

  /** A status probe that reports an authenticated session ends the burst. */
  function clearOnAuthenticatedProbe(flags, body) {
    if (notified && flags.isStatusProbe && body?.iserver?.authStatus?.authenticated) {
      notified = false;
    }
  }

  return { notify, clearOnAuthenticatedProbe };
}
