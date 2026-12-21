import net from "node:net";
import { pingMongo } from "@buydy/se-mongo";
import {
  IBKR_DEFAULT_GATEWAY_URL,
  buildIbkrGatewayLoginUrl,
  ibkrLoopbackFetch,
} from "@buydy/se-ibkr";

async function probe(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    return { reachable: true, ok: res.ok, status: res.status, body: res };
  } catch {
    // A timeout or a refused connection is an unreachable dependency, not a crash.
    return { reachable: false, ok: false, status: 0, body: null };
  } finally {
    clearTimeout(timer);
  }
}

function portOpen(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port }, () => {
      socket.end();
      resolve(true);
    });
    socket.setTimeout(timeoutMs, () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => resolve(false));
  });
}

function gatewayUrl(env) {
  return String(env.IBKR_GATEWAY_URL || IBKR_DEFAULT_GATEWAY_URL).replace(/\/+$/, "");
}

function gatewayTarget(env) {
  try {
    const url = new URL(gatewayUrl(env));
    return { host: url.hostname, port: Number(url.port) || 5055, url: gatewayUrl(env) };
  } catch {
    // A malformed IBKR_GATEWAY_URL falls back to the loopback gateway the customer install uses.
    return { host: "127.0.0.1", port: 5055, url: IBKR_DEFAULT_GATEWAY_URL };
  }
}

async function readIbkrSession(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await ibkrLoopbackFetch(`${url}/v1/api/tickle`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: ctrl.signal,
    });
    const body = await res.json();
    const auth = body?.iserver?.authStatus || {};
    return (
      res.status === 200 &&
      auth.authenticated === true &&
      auth.connected === true &&
      auth.competing !== true
    );
  } catch {
    // Gateway up but unsigned-in, or a self-signed tickle that did not answer, is not logged in.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Shared customer health. Preflight and the local UI read this one result. */
export async function readCustomerHealth(env = process.env, timeoutMs = 2000) {
  const api = String(env.STOCKS_API_URL || "").replace(/\/+$/, "");
  const mongoUrl = env.MONGO_URL || "mongodb://127.0.0.1:27017/buydy_agent";
  const gateway = gatewayTarget(env);
  const [apiProbe, mongo, ollamaProbe, ibkrGateway] = await Promise.all([
    api ? probe(api, timeoutMs) : Promise.resolve({ reachable: false, ok: false }),
    pingMongo(mongoUrl, timeoutMs),
    probe("http://127.0.0.1:11434/api/tags", timeoutMs),
    portOpen(gateway.host, gateway.port, timeoutMs),
  ]);
  let ollamaModel = false;
  if (ollamaProbe.ok && ollamaProbe.body) {
    try {
      const payload = await ollamaProbe.body.json();
      const models = Array.isArray(payload?.models) ? payload.models : [];
      ollamaModel = models.some((row) =>
        String(row?.name || row?.model || "").startsWith("qwen3.5:9b")
      );
    } catch {
      // Tags that are not JSON mean the model list is unknown, so the model stays absent.
      ollamaModel = false;
    }
  }
  const ibkrLoggedIn = ibkrGateway ? await readIbkrSession(gateway.url, timeoutMs) : false;
  return {
    hostedApi: apiProbe.reachable === true,
    mongo: mongo === true,
    ollama: ollamaProbe.ok === true,
    ollamaModel,
    ibkrGateway,
    ibkrLoggedIn,
    ibkrLoginUrl: buildIbkrGatewayLoginUrl(gateway.url),
    model: "qwen3.5:9b",
  };
}
