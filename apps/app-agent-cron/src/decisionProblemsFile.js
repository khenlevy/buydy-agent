import fs from "node:fs";
import path from "node:path";
import {
  collectDecisionProblems,
  mergeDecisionProblems,
  openAbsentByField,
  agentTraderLogDir,
} from "@buydy/se-agent";

const FILE_NAME = "decision-problems.json";
const MAX_PROBLEMS = 200;

const problemsDir = agentTraderLogDir;

function problemsPath(dir) {
  return path.join(dir || problemsDir(), FILE_NAME);
}

function rankProblems(rows) {
  return [...rows].sort((a, b) => {
    const open = Number(Boolean(a.resolvedAt)) - Number(Boolean(b.resolvedAt));
    if (open !== 0) return open;
    return String(b.lastSeen || "").localeCompare(String(a.lastSeen || ""));
  });
}

/**
 * One row per symbol, decision, and path. Absent means the field is missing.
 * Blocks means the stored value fails the bar. A re-read that no longer emits the id sets resolvedAt.
 *
 * @param {Array<object>} rows seated opportunities
 * @param {{ toolCalls?: Array<object>, dir?: string } | string} [extra]
 */
export function recordDecisionProblems(rows, extra = {}) {
  const dir = typeof extra === "string" ? extra : extra.dir;
  const toolCalls = typeof extra === "string" ? [] : extra.toolCalls || [];
  const orderAttempts = typeof extra === "string" ? [] : extra.orderAttempts || [];
  const closes = typeof extra === "string" ? [] : extra.closes || [];
  const collected = collectDecisionProblems({
    opportunities: rows,
    toolCalls,
    orderAttempts,
    closes,
  });
  if (!collected.incoming.length && !collected.buySymbols.size && !collected.present.size) {
    return [];
  }
  const file = problemsPath(dir);
  let existing = [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    existing = Array.isArray(parsed?.problems) ? parsed.problems : [];
  } catch {
    existing = [];
  }
  const at = new Date().toISOString();
  const problems = rankProblems(mergeDecisionProblems(existing, collected, at)).slice(
    0,
    MAX_PROBLEMS
  );
  const absent = openAbsentByField(problems);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `${JSON.stringify({ updatedAt: at, openAbsentByField: absent, problems }, null, 2)}\n`,
    "utf8"
  );
  return problems;
}
