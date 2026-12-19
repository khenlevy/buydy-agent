import { writeJsonLine } from "./writeJsonLine.js";
import { redactConnectionUrl } from "./redactConnectionUrl.js";

export { redactConnectionUrl } from "./redactConnectionUrl.js";
export {
  filterSensitiveData,
  isMaskedAsPotentialSecret,
  isSensitiveKey,
  SAFE_LONG_ALPHANUM_VALUE_KEYS,
} from "./filterSensitiveData.js";
export { isDebugEnabled, isTerminalPrettyLogging } from "./writeJsonLine.js";
export { createDailyJsonFileSink } from "./dailyJsonFileSink.js";

/**
 * @param {string} level
 * @param {string} message
 * @param {*} [meta]
 */
export function log(level, message, meta) {
  writeJsonLine(level, message, meta);
}

/** @param {string} msg @param {*} [meta] */
export function debug(msg, meta) {
  log("debug", msg, meta);
}

/** @param {string} msg @param {*} [meta] */
export function business(msg, meta) {
  log("business", msg, meta);
}

/** @param {string} msg @param {*} [meta] */
export function info(msg, meta) {
  log("info", msg, meta);
}

/** @param {string} msg @param {*} [meta] */
export function warn(msg, meta) {
  log("warn", msg, meta);
}

/** @param {string} msg @param {*} [meta] */
export function error(msg, meta) {
  log("error", msg, meta);
}

/**
 * Same pipeline as other levels; name signals intent at call sites.
 * @param {string} level
 * @param {string} message
 * @param {*} [meta]
 */
export function safe(level, message, meta) {
  log(level, message, meta);
}

/**
 * @param {string} msg
 * @param {string} url
 * @param {Record<string, unknown>} [meta]
 */
export function connection(msg, url, meta = {}) {
  const filteredUrl = redactConnectionUrl(url);
  business(msg, { url: filteredUrl, ...meta });
}

export default {
  debug,
  business,
  info,
  warn,
  error,
  log,
  safe,
  connection,
};
