import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { agentTracePort } from "@buydy/se-agent-profile";

let started = false;

/**
 * Loopback-only page so the trace can update the market line without a reload.
 * @param {string} logDir
 * @param {number} [tracePort] from `@buydy/se-agent-profile` when the CLI renders offline
 */
export function ensureTraceServer(logDir, tracePort) {
  if (started) return;
  started = true;
  const port = tracePort ?? agentTracePort();
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    res.setHeader("Access-Control-Allow-Origin", !origin || origin === "null" ? "*" : origin);
    res.setHeader("Cache-Control", "no-store");
    const name = (req.url || "/").split("?")[0];
    const file = name === "/" || name === "/trace.html" ? "trace.html" : name.slice(1);
    if (file !== "trace.html" && file !== "trace-status.json") {
      res.writeHead(404);
      res.end();
      return;
    }
    const full = path.join(logDir, file);
    if (!fs.existsSync(full)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.setHeader(
      "Content-Type",
      file.endsWith(".json") ? "application/json" : "text/html; charset=utf-8"
    );
    fs.createReadStream(full).pipe(res);
  });
  server.on("error", () => {});
  server.listen(port, "127.0.0.1");
  server.unref();
}
