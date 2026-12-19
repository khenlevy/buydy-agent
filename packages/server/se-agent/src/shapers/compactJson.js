const DEFAULT_MAX_CHARS = 24_000;

/**
 * JSON-serialize tool output with a hard cap so LLM context stays bounded.
 * @param {unknown} value
 * @param {{ maxChars?: number }} [options]
 * @returns {string}
 */
export function compactJson(value, options = {}) {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const json = JSON.stringify(value);
  if (json.length <= maxChars) return json;
  return JSON.stringify({
    truncated: true,
    originalChars: json.length,
    preview: json.slice(0, maxChars),
  });
}

/**
 * Keep at most `limit` array items and report total.
 * @template T
 * @param {T[]} items
 * @param {number} [limit=25]
 */
export function capList(items, limit = 25) {
  const list = Array.isArray(items) ? items : [];
  const cap = Math.min(Math.max(Number(limit) || 25, 1), 25);
  return {
    total: list.length,
    returned: Math.min(list.length, cap),
    items: list.slice(0, cap),
  };
}
