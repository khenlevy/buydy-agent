// Option readers shared by the open-market screen functions.

/** `options.now` when it is a Date, else the current time. */
export function optionNow(options) {
  return options.now instanceof Date ? options.now : new Date();
}

/** Floor of a positive finite number, else `fallback`. */
export function positiveIntOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
