const MAX_CHARS = 6_000;
const MAX_LINES = 40;

function pushScalar(lines, key, value) {
  if (value == null || value === "") return;
  if (typeof value === "object") return;
  const text = String(value).replace(/\s+/g, " ").trim();
  if (!text) return;
  lines.push(`${key}: ${text.slice(0, 180)}`);
}

function pushValue(lines, key, value) {
  if (lines.length >= MAX_LINES) return;
  if (value == null || value === "") return;
  if (Array.isArray(value)) {
    const simple = value.every(
      (item) => item == null || ["string", "number", "boolean"].includes(typeof item)
    );
    if (simple) {
      pushScalar(
        lines,
        key,
        value
          .filter((item) => item != null)
          .slice(0, 8)
          .join(", ")
      );
      return;
    }
    value.slice(0, 4).forEach((item, index) => {
      if (!item || typeof item !== "object") {
        pushScalar(lines, key, item);
        return;
      }
      const label = item.symbol || item.name || index;
      for (const [child, childValue] of Object.entries(item)) {
        if (lines.length >= MAX_LINES) return;
        pushScalar(lines, `${key}.${label}.${child}`, childValue);
      }
    });
    return;
  }
  if (typeof value === "object") {
    for (const [child, childValue] of Object.entries(value)) {
      if (lines.length >= MAX_LINES) return;
      if (childValue != null && typeof childValue === "object") continue;
      pushScalar(lines, `${key}.${child}`, childValue);
    }
    return;
  }
  pushScalar(lines, key, value);
}

/**
 * Model-facing tool text. HTTP routes keep the original object.
 *
 * @param {unknown} value
 */
export function formatToolLines(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return trimmed.slice(0, MAX_CHARS);
    try {
      return formatToolLines(JSON.parse(trimmed));
    } catch {
      return trimmed.slice(0, MAX_CHARS);
    }
  }
  if (!value || typeof value !== "object") return value == null ? "" : String(value);
  const lines = [];
  for (const [key, item] of Object.entries(value)) {
    pushValue(lines, key, item);
    if (lines.join("\n").length >= MAX_CHARS) break;
  }
  const text = lines.join("\n");
  return text.length <= MAX_CHARS ? text : text.slice(0, MAX_CHARS);
}
