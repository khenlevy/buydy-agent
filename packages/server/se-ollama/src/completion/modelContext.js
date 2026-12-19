/**
 * Native-endpoint context window management: MLX runners do not reload when
 * num_ctx changes, and big windows can fail to load on a 16 GB Mac.
 */

/** Window used for the single retry after a context load failure. */
export const FALLBACK_NUM_CTX = 8192;

/** Smallest `numCtx` that switches the client to native `/api/chat`. */
export const NATIVE_MIN_NUM_CTX = 4096;

export function bearerHeaders(apiKey, extra = {}) {
  return { authorization: `Bearer ${apiKey || "ollama"}`, ...extra };
}

export function isContextLoadError(status, text) {
  return status >= 500 && /memory|out of memory|unable to load|context length/i.test(text || "");
}

/** Whether a failed native call should be retried once at {@link FALLBACK_NUM_CTX}. */
export function shouldRetryWithFallbackContext({ useNative, numCtx, status, errText }) {
  return useNative && Number(numCtx) > FALLBACK_NUM_CTX && isContextLoadError(status, errText);
}

function findLoadedModel(psData, model) {
  const rows = Array.isArray(psData?.models) ? psData.models : [];
  return rows.find((row) => {
    const name = String(row?.model || row?.name || "");
    return name === model || name.startsWith(`${model}:`);
  });
}

/**
 * MLX runners do not reload when num_ctx changes. Unload a mismatched model
 * so the next /api/chat loads the requested window.
 */
export async function unloadIfContextDiffers({ base, model, numCtx, apiKey, fetchFn }) {
  const wanted = Math.round(Number(numCtx));
  if (!Number.isFinite(wanted)) return;
  let ps;
  try {
    ps = await fetchFn(`${base}/api/ps`, { headers: bearerHeaders(apiKey) });
  } catch {
    return;
  }
  if (!ps?.ok) return;
  const data = await ps.json().catch(() => ({}));
  const loaded = findLoadedModel(data, model);
  const current = Number(loaded?.context_length);
  if (!loaded || !Number.isFinite(current) || current === wanted) return;
  await fetchFn(`${base}/api/generate`, {
    method: "POST",
    headers: bearerHeaders(apiKey, { "content-type": "application/json" }),
    body: JSON.stringify({ model, keep_alive: 0 }),
  }).catch(() => {});
}
