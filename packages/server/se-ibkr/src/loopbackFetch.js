import http from "node:http";
import https from "node:https";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function isLoopbackHostname(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname || "").toLowerCase());
}

/**
 * Fetch-compatible HTTP/HTTPS requester for IBKR Client Portal Gateway.
 *
 * Security design:
 * - IBKR's official Client Portal Gateway uses a self-signed certificate on `https://127.0.0.1:5000`.
 * - Rather than setting `NODE_TLS_REJECT_UNAUTHORIZED=0` globally (which would weaken TLS for
 *   all outbound HTTPS traffic in the process), this requester scopes `rejectUnauthorized: false`
 *   strictly to loopback (`127.0.0.1` / `localhost` / `::1`) connections.
 *
 * @param {string} urlStr
 * @param {{ method?: string, headers?: Record<string, string>, body?: string, signal?: AbortSignal }} [init]
 * @returns {Promise<{ ok: boolean, status: number, text: () => Promise<string>, json: () => Promise<any> }>}
 */
export function ibkrLoopbackFetch(urlStr, init = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      reject(err);
      return;
    }

    const isHttps = parsed.protocol === "https:";
    const isLoopback = isLoopbackHostname(parsed.hostname);
    const transport = isHttps ? https : http;
    const method = (init.method || "GET").toUpperCase();
    const bodyStr = typeof init.body === "string" ? init.body : "";
    const headers = { ...(init.headers || {}) };
    if (!headers["user-agent"] && !headers["User-Agent"]) {
      headers["user-agent"] = "Buydy-Local-Agent/1.0";
    }
    if ((method === "POST" || method === "PUT") && headers["content-length"] === undefined) {
      headers["content-length"] = String(Buffer.byteLength(bodyStr, "utf8"));
    }

    const reqOptions = {
      protocol: parsed.protocol,
      hostname: parsed.hostname.replace(/^\[|\]$/g, ""),
      port: parsed.port || (isHttps ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method,
      headers,
      ...(isHttps ? { rejectUnauthorized: !isLoopback } : {}),
    };

    const req = transport.request(reqOptions, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      res.on("end", () => {
        const rawText = Buffer.concat(chunks).toString("utf8");
        const status = res.statusCode || 500;
        resolve({
          ok: status >= 200 && status < 300,
          status,
          text: async () => rawText,
          json: async () => (rawText ? JSON.parse(rawText) : null),
        });
      });
    });

    if (init.signal) {
      if (init.signal.aborted) {
        req.destroy(new Error("This operation was aborted"));
        return;
      }
      init.signal.addEventListener(
        "abort",
        () => {
          req.destroy(new Error("This operation was aborted"));
        },
        { once: true }
      );
    }

    req.on("error", (err) => reject(err));

    if (init.body) {
      req.write(init.body);
    }
    req.end();
  });
}
