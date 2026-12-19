/** Default local model tuned for 16 GB Apple Silicon tool-calling. */
export const OLLAMA_DEFAULT_MODEL = "qwen3.5:9b";
export const OLLAMA_DEFAULT_BASE_URL = "http://127.0.0.1:11434";
/**
 * Loaded context window. A full case plus the comparison rounds is about
 * 18,000 tokens. 20480 holds that text. Prefill of a prompt this size is
 * slow on this Mac, so the client waits 8 minutes. OLLAMA_NUM_CTX may
 * set 4096–32768. 16384 once peaked near 17 GiB.
 */
export const OLLAMA_DEFAULT_NUM_CTX = 20_480;
const OLLAMA_NUM_CTX_MIN = 4_096;
const OLLAMA_NUM_CTX_MAX = 32_768;

const LOOPBACK_HOSTNAMES = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function parseCsvSet(raw) {
  if (typeof raw !== "string" || !raw.trim()) return new Set();
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Enforces that local LLM traffic never leaves loopback unless explicitly
 * allowlisted for a future internal container network (e.g. `ollama` service on droplet).
 *
 * @param {string} baseUrl
 * @param {{ allowRemoteHost?: boolean, allowedHosts?: Iterable<string> }} [options]
 * @returns {URL}
 */
export function assertLoopbackOrAllowedHost(baseUrl, options = {}) {
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    const err = new Error(`Invalid Ollama baseUrl: ${baseUrl}`);
    err.code = "OLLAMA_INVALID_URL";
    throw err;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    const err = new Error(`Unsupported Ollama protocol: ${parsed.protocol}`);
    err.code = "OLLAMA_INVALID_PROTOCOL";
    throw err;
  }

  const host = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(host)) {
    return parsed;
  }

  const allowRemote = Boolean(options.allowRemoteHost);
  const allowedSet = new Set(
    Array.from(options.allowedHosts || [], (h) => String(h).toLowerCase())
  );

  if (allowRemote && (allowedSet.size === 0 || allowedSet.has(host))) {
    return parsed;
  }

  const err = new Error(
    `Security gate blocked non-loopback LLM host "${host}". Bind Ollama to 127.0.0.1 or set OLLAMA_ALLOW_REMOTE_HOST=true with OLLAMA_ALLOWED_HOSTS=${host}.`
  );
  err.code = "OLLAMA_NON_LOOPBACK_BLOCKED";
  throw err;
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function resolveOllamaConfig(env = process.env) {
  const baseUrlRaw =
    (typeof env.OLLAMA_BASE_URL === "string" && env.OLLAMA_BASE_URL.trim()) ||
    (typeof env.AGENT_LLM_BASE_URL === "string" && env.AGENT_LLM_BASE_URL.trim()) ||
    OLLAMA_DEFAULT_BASE_URL;
  const baseUrl = baseUrlRaw.replace(/\/+$/, "").replace(/\/v1$/, "");
  const model =
    (typeof env.OLLAMA_MODEL === "string" && env.OLLAMA_MODEL.trim()) ||
    (typeof env.AGENT_LLM_MODEL === "string" && env.AGENT_LLM_MODEL.trim()) ||
    OLLAMA_DEFAULT_MODEL;
  const apiKey = (typeof env.OLLAMA_API_KEY === "string" && env.OLLAMA_API_KEY.trim()) || "ollama";
  const allowRemoteHost = env.OLLAMA_ALLOW_REMOTE_HOST === "true";
  const allowedHosts = parseCsvSet(env.OLLAMA_ALLOWED_HOSTS);
  const timeoutMs = Number(env.OLLAMA_TIMEOUT_MS) > 0 ? Number(env.OLLAMA_TIMEOUT_MS) : 480_000;
  const requestedCtx = Number(env.OLLAMA_NUM_CTX);
  const numCtx = Math.min(
    OLLAMA_NUM_CTX_MAX,
    Math.max(
      OLLAMA_NUM_CTX_MIN,
      Number.isFinite(requestedCtx) && requestedCtx > 0 ? requestedCtx : OLLAMA_DEFAULT_NUM_CTX
    )
  );

  assertLoopbackOrAllowedHost(baseUrl, { allowRemoteHost, allowedHosts });

  return {
    baseUrl,
    model,
    apiKey,
    allowRemoteHost,
    allowedHosts: [...allowedHosts],
    timeoutMs,
    numCtx,
  };
}

/**
 * @param {NodeJS.ProcessEnv} [env=process.env]
 */
export function isOllamaConfigured(env = process.env) {
  const provider = String(env.AGENT_LLM_PROVIDER || "")
    .trim()
    .toLowerCase();
  if (provider === "ollama" || provider === "local") return true;
  return Boolean(
    (typeof env.OLLAMA_MODEL === "string" && env.OLLAMA_MODEL.trim()) ||
      (typeof env.OLLAMA_BASE_URL === "string" && env.OLLAMA_BASE_URL.trim())
  );
}
