import fs from "node:fs";
import { renderAgentTrace } from "./renderAgentTrace.js";

/**
 * Re-render the trace page whenever the trader writes to its log folder. One renderer for the
 * owner's trace process and the client's agent server.
 *
 * @param {string} logDir
 */
export function startTraceRenderer(logDir) {
  fs.mkdirSync(logDir, { recursive: true });
  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        renderAgentTrace(logDir);
      } catch {
        /* the page is best-effort; the next log write renders it again */
      }
    }, 150);
  }
  schedule();
  try {
    fs.watch(logDir, { persistent: true }, schedule);
  } catch {
    /* the first render still ran */
  }
}
