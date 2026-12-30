import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  assertLoopbackOrAllowedHost,
  OLLAMA_DEFAULT_BASE_URL,
  OLLAMA_DEFAULT_MODEL,
} from "./config.js";

/**
 * Verify local Ollama daemon is reachable and inspect installed models.
 *
 * @param {{ baseUrl?: string, model?: string, allowRemoteHost?: boolean, allowedHosts?: string[], fetchFn?: typeof fetch }} [options]
 */
export async function checkOllamaHealth(options = {}) {
  const {
    baseUrl = OLLAMA_DEFAULT_BASE_URL,
    model = "",
    allowRemoteHost = false,
    allowedHosts = [],
    fetchFn = fetch,
  } = options;

  const normalizedBase = String(baseUrl).replace(/\/+$/, "").replace(/\/v1$/, "");
  const parsed = assertLoopbackOrAllowedHost(normalizedBase, {
    allowRemoteHost,
    allowedHosts,
  });

  try {
    const resp = await fetchFn(`${normalizedBase}/api/tags`, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    if (!resp.ok) {
      return {
        ok: false,
        host: parsed.hostname,
        baseUrl: normalizedBase,
        status: resp.status,
        models: [],
        hasRequestedModel: false,
      };
    }
    const data = await resp.json();
    const models = Array.isArray(data?.models)
      ? data.models.map((m) => m.name || m.model).filter(Boolean)
      : [];
    const requested = model.trim();
    const hasRequestedModel = requested
      ? models.some((m) => m === requested || m.startsWith(`${requested}:`))
      : true;

    return {
      ok: true,
      host: parsed.hostname,
      loopbackOnly: !allowRemoteHost,
      baseUrl: normalizedBase,
      models,
      requestedModel: requested || null,
      hasRequestedModel,
    };
  } catch (error) {
    return {
      ok: false,
      host: parsed.hostname,
      loopbackOnly: !allowRemoteHost,
      baseUrl: normalizedBase,
      error: error?.message || String(error),
      models: [],
      hasRequestedModel: false,
    };
  }
}

export function resolveOllamaBinaryPath() {
  const windows = process.platform === "win32";
  const candidates = windows
    ? [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe")]
    : [
        "/opt/homebrew/bin/ollama",
        path.join(os.homedir(), ".local", "bin", "ollama"),
        "/usr/local/bin/ollama",
        "/usr/bin/ollama",
      ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  try {
    // `where` prints every match, one per line.
    return execFileSync(windows ? "where" : "which", ["ollama"], {
      encoding: "utf8",
    })
      .split(/\r?\n/)[0]
      .trim();
  } catch {
    return null;
  }
}

/**
 * Self-activating bootstrap for local Ollama (`127.0.0.1:11434`):
 * 1. Checks if the local Ollama daemon is already listening on loopback.
 * 2. If not running (e.g. before `yarn release:agent`), spawns `ollama serve` bound strictly to `127.0.0.1:11434`.
 * 3. If the requested model (`qwen3.5:9b`) is not yet pulled locally, pulls it automatically when `autoPull !== false`.
 *
 * @param {{
 *   baseUrl?: string,
 *   model?: string,
 *   autoStartDaemon?: boolean,
 *   autoPullModel?: boolean,
 * }} [options]
 */
export async function ensureOllamaReady(options = {}) {
  const baseUrl = (options.baseUrl || OLLAMA_DEFAULT_BASE_URL)
    .replace(/\/+$/, "")
    .replace(/\/v1$/, "");
  const model = (options.model || OLLAMA_DEFAULT_MODEL).trim();
  const autoStartDaemon = options.autoStartDaemon !== false;
  const autoPullModel = options.autoPullModel !== false;

  const parsed = assertLoopbackOrAllowedHost(baseUrl);
  const bindHostPort = `${parsed.hostname}:${parsed.port || "11434"}`;

  let health = await checkOllamaHealth({ baseUrl, model });

  if (!health.ok && autoStartDaemon) {
    const ollamaBin = resolveOllamaBinaryPath();
    if (!ollamaBin) {
      const err = new Error(
        "Ollama binary is not installed yet. Run `yarn release:agent` or `brew install ollama` to install it."
      );
      err.code = "OLLAMA_BINARY_NOT_FOUND";
      throw err;
    }

    const child = spawn(ollamaBin, ["serve"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        OLLAMA_HOST: bindHostPort,
        OLLAMA_ORIGINS: "http://127.0.0.1,http://localhost",
      },
    });
    child.unref();

    const started = Date.now();
    while (Date.now() - started < 12_000) {
      health = await checkOllamaHealth({ baseUrl, model });
      if (health.ok) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  if (health.ok && !health.hasRequestedModel && autoPullModel) {
    const ollamaBin = resolveOllamaBinaryPath();
    if (ollamaBin) {
      execFileSync(ollamaBin, ["pull", model], {
        stdio: "inherit",
        env: {
          ...process.env,
          OLLAMA_HOST: bindHostPort,
        },
      });
      health = await checkOllamaHealth({ baseUrl, model });
    }
  }

  return health;
}
