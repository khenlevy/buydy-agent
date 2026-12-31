import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "./decisions/agentLogDir.js";

/** Its own folder: the trace page renders again on every write directly in the log folder. */
const FILE = path.join("trader-state", "heartbeat.json");

/** The trader beats every few seconds; after this long without one it is not working. */
export const HEARTBEAT_STALE_MS = 60_000;

/** @returns {{ at: number, lastCycle: { ok: boolean, at: number, error?: string } | null } | null} */
export function readTraderHeartbeat(dir = agentTraderLogDir()) {
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(dir, FILE), "utf8"));
    return { at: Number(saved.at) || 0, lastCycle: saved.lastCycle || null };
  } catch {
    // No trader has run here yet.
    return null;
  }
}

/** The trader process writes this while it lives. Without `lastCycle` the saved one stays; null clears it. */
export function writeTraderHeartbeat({ lastCycle } = {}, dir = agentTraderLogDir()) {
  const file = path.join(dir, FILE);
  const next = {
    at: Date.now(),
    lastCycle: lastCycle === undefined ? readTraderHeartbeat(dir)?.lastCycle || null : lastCycle,
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Renamed into place, so a reader never sees half a file.
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(next)}\n`);
  fs.renameSync(`${file}.tmp`, file);
}
