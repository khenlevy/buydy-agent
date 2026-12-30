import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "./decisions/agentLogDir.js";

const FILE = "supervisor-control.json";

export function controlFilePath(dir = agentTraderLogDir()) {
  return path.join(dir, FILE);
}

export function readControl(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(controlFilePath(dir), "utf8"));
    return {
      paused: parsed.paused === true,
      status: typeof parsed.status === "string" ? parsed.status : "running",
      profile: typeof parsed.profile === "string" ? parsed.profile : "paper",
      detail: typeof parsed.detail === "string" ? parsed.detail : "",
    };
  } catch {
    // A missing or unreadable control file means the supervisor has not paused the trader.
    return { paused: false, status: "running", profile: "paper", detail: "" };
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

export function startControl(profile, dir) {
  return writeControl({ paused: false, status: "running", profile, detail: "" }, dir);
}
