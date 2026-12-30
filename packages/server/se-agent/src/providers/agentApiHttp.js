export function joinUrl(baseUrl, path) {
  return `${String(baseUrl).replace(/\/+$/, "")}${path}`;
}

export function toQuery(params) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    if (Array.isArray(value)) qs.set(key, value.join(","));
    else if (typeof value === "boolean") qs.set(key, value ? "true" : "false");
    else qs.set(key, String(value));
  }
  return qs.toString();
}

/** Parse a JSON API body, or return a short raw snippet when the payload is not JSON. */
export function parseApiResponseText(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 400) };
  }
}
