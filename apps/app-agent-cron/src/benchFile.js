import fs from "node:fs";
import path from "node:path";
import { agentTraderLogDir } from "@buydy/se-agent";

const FILE_NAME = "bench.json";

function benchPath(dir) {
  return path.join(dir || agentTraderLogDir(), FILE_NAME);
}

/**
 * Near misses the market-open sprint re-challenges. A missing or broken file is an empty bench.
 *
 * @param {string} [dir]
 * @returns {object[]}
 */
export function readBench(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(benchPath(dir), "utf8"));
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch {
    return [];
  }
}

/**
 * @param {object[]} entries
 * @param {string} [dir]
 */
export function writeBench(entries, dir) {
  const file = benchPath(dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = {
    updatedAt: new Date().toISOString(),
    entries: Array.isArray(entries) ? entries : [],
  };
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(body, null, 2)}\n`, "utf8");
  fs.renameSync(temp, file);
  return body.entries;
}
