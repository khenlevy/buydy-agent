import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "./decisions/agentLogDir.js";

const FILE = "supervisor-control.json";

/** Status from the start of a worker until its trader answers its first tick. */
export const STARTING_STATUS = "starting";

export function controlFilePath(dir = agentTraderLogDir()) {
  return path.join(dir, FILE);
}

export function readControl(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(controlFilePath(dir), "utf8"));
    return {
      paused: parsed.paused === true,
      draining: parsed.draining === true,
      status: typeof parsed.status === "string" ? parsed.status : "running",
      profile: typeof parsed.profile === "string" ? parsed.profile : "paper",
      detail: typeof parsed.detail === "string" ? parsed.detail : "",
    };
  } catch {
    // A missing or unreadable control file means the supervisor has not paused the trader.
    return { paused: false, draining: false, status: "running", profile: "paper", detail: "" };
  }
}

function writeControl(patch, dir) {
  const root = dir || agentTraderLogDir();
  const next = { ...readControl(root), ...patch };
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(controlFilePath(root), `${JSON.stringify(next)}\n`);
  return next;
}

export function pauseAgent(dir) {
  return writeControl({ paused: true }, dir);
}

export function resumeAgent(dir) {
  return writeControl({ paused: false }, dir);
}

/**
 * An update holds the trader while the release is swapped. It is not the user's Pause: ending the
 * hold never resumes an agent the user paused.
 */
export function setUpdateHold(draining, dir) {
  return writeControl({ draining: draining === true }, dir);
}

/** The trader is the only writer of status. A repeated status is not rewritten. */
export function markTraderStatus(status, dir) {
  const current = readControl(dir);
  if (current.status === status) return current;
  return writeControl({ status, detail: "" }, dir);
}

/** Status before the trader can start; `detail` is the one sentence that says what to do. */
export const SETUP_NEEDED_STATUS = "setup";

export function markSetupNeeded(detail, dir) {
  return writeControl({ status: SETUP_NEEDED_STATUS, detail: String(detail || "") }, dir);
}

/**
 * A trader process was started. The user's pause outlives the restart and the update hold ends.
 * `clearPause` is for the one update made by an older launcher, which drained with the pause flag.
 */
export function startControl(profile, dir, { clearPause = false } = {}) {
  return writeControl(
    {
      ...(clearPause ? { paused: false } : {}),
      draining: false,
      status: STARTING_STATUS,
      profile,
      detail: "",
    },
    dir
  );
}
