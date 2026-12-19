import util from "util";
import { filterSensitiveData } from "./filterSensitiveData.js";

/**
 * @param {string} level
 * @param {string} message
 * @param {*} meta
 * @returns {string}
 */
export function formatMessage(level, message, meta) {
  if (!meta) return message;
  try {
    const filteredMeta = filterSensitiveData(meta);
    return `${message} ${util.inspect(filteredMeta, { depth: 1, breakLength: 80 })}`;
  } catch {
    return `${message} [meta_error]`;
  }
}
