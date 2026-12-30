// Single job: say that the installer is guiding setup in its terminal window, so the launcher does
// not open the agent page at the same time.
import fs from "node:fs";
import path from "node:path";
import { customerDataHome } from "@buydy/se-agent-profile";

/** A window closed halfway leaves the marker behind; after this long it no longer counts. */
const MARKER_MAX_AGE_MS = 30 * 60_000;

function markerPath(env) {
  return path.join(customerDataHome(env), "terminal-setup");
}

export function markTerminalSetup(env = process.env) {
  fs.mkdirSync(customerDataHome(env), { recursive: true });
  fs.writeFileSync(markerPath(env), `${process.pid}\n`);
}

export function clearTerminalSetup(env = process.env) {
  fs.rmSync(markerPath(env), { force: true });
}

export function terminalSetupActive(env = process.env, now = Date.now()) {
  const stat = fs.statSync(markerPath(env), { throwIfNoEntry: false });
  return Boolean(stat) && now - stat.mtimeMs < MARKER_MAX_AGE_MS;
}
