import path from "node:path";
import { agentTraderLogDir, readJsonRecovered, writeJsonAtomic } from "@buydy/se-agent";

const FILE_NAME = "holding-shadow.json";
/** Oldest entries leave first past this many. */
export const MAX_SHADOW_ENTRIES = 500;

function shadowPath(dir) {
  return path.join(dir || agentTraderLogDir(), FILE_NAME);
}

function emptyShadow() {
  return { holdings: {}, entries: [], summary: {} };
}

/**
 * The holding shadow: the last scored reading of each holding, every shadow decision with its
 * outcomes, and the outcome summary. A missing or broken file is an empty shadow.
 *
 * @param {string} [dir]
 */
export function readHoldingShadow(dir) {
  try {
    const parsed = readJsonRecovered(shadowPath(dir));
    if (!parsed) return emptyShadow();
    return {
      holdings: parsed?.holdings && typeof parsed.holdings === "object" ? parsed.holdings : {},
      entries: Array.isArray(parsed?.entries) ? parsed.entries : [],
      summary: parsed?.summary && typeof parsed.summary === "object" ? parsed.summary : {},
    };
  } catch {
    return emptyShadow();
  }
}

/**
 * @param {{ holdings: object, entries: object[], summary: object }} shadow
 * @param {string} [dir]
 */
export function writeHoldingShadow(shadow, dir) {
  const entries = Array.isArray(shadow?.entries) ? shadow.entries : [];
  const body = {
    updatedAt: new Date().toISOString(),
    note:
      "Shadow only: nothing here trades. Outcome > 0 means the shadow rule beat what the agent " +
      "did; for kind 'sell' it is the move after the real sale.",
    summary: shadow?.summary || {},
    holdings: shadow?.holdings || {},
    entries: entries.slice(-MAX_SHADOW_ENTRIES),
  };
  writeJsonAtomic(shadowPath(dir), body);
  return body;
}
