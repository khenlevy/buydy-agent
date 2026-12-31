import { ibkrError } from "../shared/ibkrError.js";

function parseGatewayBody(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON gateway pages (HTML login, proxies) are kept as a short raw excerpt.
    return { raw: text.slice(0, 400) };
  }
}

function isAuthRejection(status) {
  return status === 401 || status === 403;
}

function httpErrorCode(status) {
  if (status === 429) return "IBKR_RATE_LIMITED";
  if (isAuthRejection(status)) return "IBKR_UNAUTHORIZED";
  return "IBKR_HTTP_ERROR";
}

/**
 * Single HTTP path to the Client Portal Gateway. Every request is checked by the safety
 * circuit first and reported to it after; non-2xx answers throw without retry.
 *
 * @param {{
 *   gatewayUrl: string,
 *   fetchFn: Function,
 *   timeoutMs: number,
 *   circuit: ReturnType<typeof import("../safety/safetyCircuit.js").createIbkrSafetyCircuit>,
 *   pacer: ReturnType<typeof import("../safety/pacer.js").createIbkrPacer>,
 *   onAuthRejected: () => void,
 *   unauthorizedNotifier: ReturnType<typeof import("./unauthorizedNotifier.js").createUnauthorizedNotifier>,
 * }} deps
 */
export function createGatewayHttp(deps) {
  const { gatewayUrl, fetchFn, timeoutMs, circuit, pacer, onAuthRejected, unauthorizedNotifier } =
    deps;

  /** Unpaced call; use inside `pacer.runExclusive` steps or via `requestIbkr`. */
  async function executeRawHttp(path, init = {}, flags = {}) {
    circuit.assertRequestAllowed(path, flags);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const url = `${gatewayUrl}/v1/api${path}`;
    try {
      const resp = await fetchFn(url, {
        ...init,
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          "user-agent": "Buydy-Local-Agent/1.0",
          ...(init.headers || {}),
        },
        signal: controller.signal,
      });
      const text = await resp.text();
      const body = parseGatewayBody(text);
      // A report this account may not read is not a lost session: it must not halt trading.
      const reportRefused = flags.isReportRead === true && isAuthRejection(resp.status);
      if (!reportRefused) circuit.recordHttpResult(path, resp.status, body);

      if (!resp.ok) {
        if (isAuthRejection(resp.status) && !reportRefused) {
          onAuthRejected();
          unauthorizedNotifier.notify();
        }
        throw ibkrError(
          `IBKR Gateway ${resp.status} ${path}: ${body?.error || body?.message || text.slice(0, 200)}`,
          httpErrorCode(resp.status),
          resp.status
        );
      }

      unauthorizedNotifier.clearOnAuthenticatedProbe(flags, body);
      return body;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Paced, serialized call through the FIFO mutex. */
  function requestIbkr(path, init = {}, flags = {}) {
    const method = (init.method || "GET").toUpperCase();
    return pacer.schedule(path, method, () => executeRawHttp(path, init, flags));
  }

  return { executeRawHttp, requestIbkr };
}
