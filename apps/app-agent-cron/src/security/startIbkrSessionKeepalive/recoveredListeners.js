// Subscriber list for "session ready" notifications; a throwing listener never breaks the supervisor.

export function createRecoveredListeners() {
  let listeners = [];
  return {
    /** Register `fn`; returns an unsubscribe function. Non-functions are ignored. */
    add(fn) {
      if (typeof fn === "function") listeners.push(fn);
      return () => {
        listeners = listeners.filter((x) => x !== fn);
      };
    },
    notify(status) {
      for (const fn of listeners) {
        try {
          fn(status);
        } catch {
          /* ignore */
        }
      }
    },
  };
}
