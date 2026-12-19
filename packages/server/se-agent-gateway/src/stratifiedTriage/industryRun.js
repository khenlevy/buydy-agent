// Reorder picks so no more than two names of one industry sit back to back.
import { industryOf } from "./rowReaders.js";

const MAX_INDUSTRY_RUN = 2;

function trailingRun(out, industry) {
  let run = 0;
  for (let i = out.length - 1; i >= 0; i -= 1) {
    if (industryOf(out[i]) !== industry) break;
    run += 1;
  }
  return run;
}

/**
 * Defers a row that would extend a same-industry run past the limit, then retries
 * deferred rows a bounded number of times. Rows that never fit are dropped.
 *
 * @param {object[]} rows
 */
export function limitIndustryRun(rows) {
  const out = [];
  const deferred = [];
  const place = (row) => {
    const industry = industryOf(row);
    if (industry && trailingRun(out, industry) >= MAX_INDUSTRY_RUN) return false;
    out.push(row);
    return true;
  };
  for (const row of rows) {
    if (!place(row)) deferred.push(row);
  }
  let guard = deferred.length * 2 + 1;
  while (deferred.length && guard > 0) {
    guard -= 1;
    const row = deferred.shift();
    if (!place(row)) deferred.push(row);
  }
  return out;
}
