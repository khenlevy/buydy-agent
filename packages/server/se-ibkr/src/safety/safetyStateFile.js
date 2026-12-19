import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { IBKR_PENALTY_BOX_COOLDOWN_MS } from "./constants.js";

const SAFETY_STATE_FILENAME = "ibkr-safety-state.json";

function resolveDefaultLogDir() {
  if (process.env.AGENT_AUDIT_LOG_DIR) return process.env.AGENT_AUDIT_LOG_DIR;
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i += 1) {
    if (
      fs.existsSync(path.join(dir, "package.json")) &&
      fs.existsSync(path.join(dir, "packages"))
    ) {
      return path.join(dir, "logs", "agent-trader");
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export function resolveIbkrSafetyStatePath(customPath) {
  if (customPath === false) return null;
  if (typeof customPath === "string" && customPath.trim()) return customPath.trim();
  const logDir = resolveDefaultLogDir();
  return logDir ? path.join(logDir, SAFETY_STATE_FILENAME) : null;
}

export function readPersistedIbkrSafetyState(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    // A corrupt or half-written state file reads as empty; the next write replaces it.
    return {};
  }
}

export function writePersistedIbkrSafetyState(filePath, patch = {}) {
  if (!filePath) return null;
  try {
    const prev = readPersistedIbkrSafetyState(filePath);
    const next = {
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, {
      mode: 0o600,
    });
    fs.renameSync(tmp, filePath);
    return next;
  } catch {
    // Persistence is best-effort; callers treat a null return as "not persisted".
    return null;
  }
}

/**
 * Epoch ms of a persisted ISO timestamp, `0` when absent (NaN when unparseable).
 *
 * @param {string|null|undefined} iso
 * @returns {number}
 */
export function persistedTimeMs(iso) {
  return iso ? new Date(iso).getTime() : 0;
}

/**
 * True when a persisted ISO timestamp is still in the future.
 *
 * @param {string|null|undefined} iso
 * @param {number} nowMs
 */
export function isPersistedTimeActive(iso, nowMs) {
  const ms = persistedTimeMs(iso);
  return Number.isFinite(ms) && ms > nowMs;
}

/**
 * Persist a 15-minute HTTP 429 penalty box tripped by `apiPath`.
 *
 * @param {string|null} filePath
 * @param {string} apiPath
 * @param {number} nowMs
 * @returns {{ penaltyUntilMs: number, untilIso: string }}
 */
export function persistIbkrPenaltyBox(filePath, apiPath, nowMs) {
  const penaltyUntilMs = nowMs + IBKR_PENALTY_BOX_COOLDOWN_MS;
  const untilIso = new Date(penaltyUntilMs).toISOString();
  writePersistedIbkrSafetyState(filePath, {
    penaltyUntil: untilIso,
    lastRateLimitPath: apiPath,
  });
  return { penaltyUntilMs, untilIso };
}

/**
 * Persist the earliest time the next `/iserver/auth/ssodh/init` may run.
 *
 * @param {string|null} filePath
 * @param {number} untilMs
 */
export function persistSsodhCooldownUntil(filePath, untilMs) {
  writePersistedIbkrSafetyState(filePath, {
    ssodhCooldownUntil: new Date(untilMs).toISOString(),
  });
}
