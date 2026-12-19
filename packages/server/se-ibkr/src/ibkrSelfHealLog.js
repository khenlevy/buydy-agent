import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const STEP_ORDER = [
  "maintain_start",
  "tickle_probe",
  "skip_assumed_ok",
  "penalty_box",
  "tickle_401_attempt_bridge",
  "bridge_rebuild_start",
  "bridge_rebuild_sso_validate",
  "bridge_rebuild_reauthenticate",
  "bridge_rebuild_ssodh",
  "bridge_rebuild_done",
  "maintain_ready",
  "maintain_down",
  "supervisor_tick",
  "recover_start",
  "recover_done",
  "circuit_session_clear",
  "e2e_drill",
  "sso_renew_start",
  "sso_renew_done",
  "auto_heal_cold_drill",
];

function resolveHealLogDir() {
  if (process.env.IBKR_SELF_HEAL_LOG_DIR) return process.env.IBKR_SELF_HEAL_LOG_DIR;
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
  return path.join(process.cwd(), "logs", "agent-trader");
}

function isVerboseEnabled() {
  const v = String(process.env.IBKR_SELF_HEAL_VERBOSE || "true")
    .trim()
    .toLowerCase();
  return v !== "0" && v !== "false" && v !== "off";
}

const HEAL_FILE_RE = /^ibkr-self-heal-(\d{4}-\d{2}-\d{2})\.log$/;
let lastPrunedDay = null;

function maxHealDayFiles() {
  const n = Number(process.env.IBKR_SELF_HEAL_MAX_DAY_FILES);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : 3;
}

/**
 * Keeps the newest `IBKR_SELF_HEAL_MAX_DAY_FILES` (default 3) day files, today included.
 *
 * @param {string} dir
 * @param {number} [keep]
 * @returns {string[]} deleted file names
 */
export function pruneIbkrSelfHealLogs(dir, keep = maxHealDayFiles()) {
  const days = fs
    .readdirSync(dir)
    .filter((name) => HEAL_FILE_RE.test(name))
    .sort()
    .reverse();
  const deleted = [];
  for (const name of days.slice(keep)) {
    try {
      fs.unlinkSync(path.join(dir, name));
      deleted.push(name);
    } catch {
      /* ignore */
    }
  }
  return deleted;
}

/**
 * @param {string} step
 * @param {Record<string, unknown>} [meta]
 */
export function logIbkrSelfHealStep(step, meta = {}) {
  if (!isVerboseEnabled()) return;
  const line = JSON.stringify({
    time: new Date().toISOString(),
    kind: "ibkr-self-heal",
    step,
    ...meta,
  });
  try {
    const dir = resolveHealLogDir();
    fs.mkdirSync(dir, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    fs.appendFileSync(path.join(dir, `ibkr-self-heal-${day}.log`), `${line}\n`, { mode: 0o600 });
    if (lastPrunedDay !== day) {
      lastPrunedDay = day;
      pruneIbkrSelfHealLogs(dir);
    }
  } catch {
    /* ignore */
  }
  if (process.env.IBKR_SELF_HEAL_STDOUT === "1") {
    process.stdout.write(`${line}\n`);
  }
}

export function listIbkrSelfHealSteps() {
  return STEP_ORDER;
}
