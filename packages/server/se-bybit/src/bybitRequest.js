import { signBybitV5 } from "./signRequest.js";

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    qs.set(key, String(value));
  }
  const text = qs.toString();
  return text;
}

/**
 * @param {{
 *   baseUrl: string,
 *   apiKey: string,
 *   apiSecret: string,
 *   recvWindow: number,
 *   fetchFn?: typeof fetch,
 * }} client
 */
export function createBybitClient(client) {
  const fetchFn = client.fetchFn || fetch;
  const baseUrl = String(client.baseUrl).replace(/\/+$/, "");

  async function request(method, path, { query, body, auth = true } = {}) {
    const url = new URL(`${baseUrl}${path.startsWith("/") ? path : `/${path}`}`);
    const queryStr = query ? buildQuery(query) : "";
    if (queryStr) url.search = queryStr;

    const timestamp = String(Date.now());
    const bodyStr = body ? JSON.stringify(body) : "";
    const signPayload =
      method === "GET" || method === "DELETE"
        ? `${timestamp}${client.apiKey}${client.recvWindow}${queryStr}`
        : `${timestamp}${client.apiKey}${client.recvWindow}${bodyStr}`;

    const headers = {
      accept: "application/json",
      "content-type": "application/json",
    };
    if (auth) {
      headers["X-BAPI-API-KEY"] = client.apiKey;
      headers["X-BAPI-SIGN"] = signBybitV5(client.apiSecret, signPayload);
      headers["X-BAPI-TIMESTAMP"] = timestamp;
      headers["X-BAPI-RECV-WINDOW"] = String(client.recvWindow);
    }

    const resp = await fetchFn(url.toString(), {
      method,
      headers,
      body: bodyStr || undefined,
    });
    const text = await resp.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text.slice(0, 400) };
    }
    if (!resp.ok) {
      const err = new Error(
        `Bybit HTTP ${resp.status} ${path}: ${parsed?.retMsg || parsed?.retCode || text.slice(0, 200)}`
      );
      err.statusCode = resp.status;
      err.bybit = parsed;
      throw err;
    }
    if (parsed && parsed.retCode !== undefined && Number(parsed.retCode) !== 0) {
      const err = new Error(
        `Bybit ${path} retCode=${parsed.retCode} ${parsed.retMsg || ""}`.trim()
      );
      err.statusCode = 400;
      err.bybit = parsed;
      throw err;
    }
    return parsed;
  }

  return { request, baseUrl };
}
