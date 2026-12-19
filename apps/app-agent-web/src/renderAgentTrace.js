import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "@buydy/se-agent";
import { readBook, readPicks } from "./traderFiles.js";
import { ensureTraceServer } from "./traceStatusServer.js";
import { buildRunStatusPair, runCopy } from "./trace/runCopy.js";
import { renderTracePage } from "./trace/tracePage.js";
import { formatAgentTraceText } from "./trace/traceText.js";
import { presentStamps } from "./trace/traceFormat.js";
import {
  findLiveCard,
  groupAgentTrace,
  investigatingSymbol,
  readRecentRecords,
} from "./trace/traceRecords.js";

export { buildRunStatus } from "./trace/runStatus.js";
export { formatAgentTraceText, groupAgentTrace };

const RECORDS_READ = 8000;
const RECORDS_GROUPED = 500;
const CARDS_SHOWN = 8;

/** The running profile's storage dir (see @buydy/se-agent-profile); one resolver for the agent. */
export function resolveAgentLogDir() {
  return agentTraderLogDir();
}

/** trace-status.json body: the stock strip at the top level (legacy readers) plus both strips. */
function traceStatusJson(records, cards) {
  const liveCard = findLiveCard(cards);
  const pair = buildRunStatusPair({
    records,
    investigating: investigatingSymbol(liveCard) || "",
    live: Boolean(liveCard),
  });
  const stocks = runCopy(pair.stocks);
  const etfs = runCopy(pair.etfs);
  return JSON.stringify({ ...stocks, stocks, etfs });
}

const TRACE_FILES = ["trace.html", "trace.txt", "trace-status.json"];

/**
 * `logs/agent-trader/` itself is the pre-split folder. The live page is
 * `logs/agent-trader/live/trace.html`. Never write a page in the shared folder.
 *
 * @param {string} logDir
 */
function legacySharedRoot(logDir) {
  return (
    path.basename(path.resolve(logDir)) === "agent-trader" &&
    fs.existsSync(path.join(logDir, "live"))
  );
}

/**
 * Rewrite `<profile>/trace.html` (plus trace-status.json and trace.txt) from the daily log.
 *
 * @param {string} logDir
 * @param {{ tracePort?: number }} [options]
 */
export function renderAgentTrace(logDir, options = {}) {
  if (legacySharedRoot(logDir)) {
    for (const name of TRACE_FILES) {
      const full = path.join(logDir, name);
      if (fs.existsSync(full)) fs.unlinkSync(full);
    }
    return "";
  }
  const records = readRecentRecords(logDir, RECORDS_READ);
  const cards = groupAgentTrace(records.slice(-RECORDS_GROUPED)).slice(-CARDS_SHOWN).reverse();
  const picks = readPicks(logDir);
  const book = readBook(logDir);
  const html = renderTracePage({ logDir, cards, picks, book, records });
  fs.mkdirSync(logDir, { recursive: true });
  const filePath = path.join(logDir, "trace.html");
  fs.writeFileSync(filePath, html, "utf8");
  fs.writeFileSync(path.join(logDir, "trace-status.json"), traceStatusJson(records, cards), "utf8");
  fs.writeFileSync(
    path.join(logDir, "trace.txt"),
    `${presentStamps(formatAgentTraceText(records, { book }))}\n`,
    "utf8"
  );
  ensureTraceServer(logDir, options.tracePort);
  return filePath;
}
