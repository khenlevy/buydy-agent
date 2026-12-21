import { execFile } from "node:child_process";
import os from "node:os";

/**
 * What the agent costs this machine right now: system memory and load, the agent's own processes,
 * and Ollama with the model it holds. Read on each Status refresh; nothing is stored.
 *
 * Process rows come from `ps` (macOS, Linux). Windows reports system figures only.
 */

function psRows() {
  if (process.platform === "win32") return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile(
      "ps",
      ["-axo", "pid=,rss=,%cpu=,command="],
      { maxBuffer: 8 * 1024 * 1024 },
      (err, out) => {
        if (err) {
          resolve([]);
          return;
        }
        resolve(
          String(out)
            .split("\n")
            .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/))
            .filter(Boolean)
            .map(([, pid, rss, cpu, command]) => ({
              pid: Number(pid),
              rssBytes: Number(rss) * 1024,
              cpuPct: Number(cpu),
              command,
            }))
        );
      }
    );
  });
}

function sum(rows) {
  return rows.reduce(
    (acc, row) => ({
      rssBytes: acc.rssBytes + row.rssBytes,
      cpuPct: acc.cpuPct + row.cpuPct,
      count: acc.count + 1,
    }),
    { rssBytes: 0, cpuPct: 0, count: 0 }
  );
}

/** The agent's processes: this server, the trader, the launcher and the tray helper. */
function isAgentProcess(command, codeRoot) {
  if (/tray_darwin|tray_windows/.test(command)) return true;
  if (!/node/.test(command)) return false;
  return (
    (codeRoot && command.includes(codeRoot)) ||
    /buydy-agent|app-agent-cron|app-agent-web/.test(command)
  );
}

async function readOllamaModels(baseUrl, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/ps`, { signal: ctrl.signal });
    if (!res.ok) return [];
    const body = await res.json();
    return (Array.isArray(body?.models) ? body.models : []).map((row) => ({
      name: String(row?.name || row?.model || ""),
      sizeBytes: Number(row?.size) || 0,
      vramBytes: Number(row?.size_vram) || 0,
    }));
  } catch {
    // Ollama down: no model is loaded.
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {{ env?: NodeJS.ProcessEnv, timeoutMs?: number }} [options]
 */
export async function readMachineStatus({ env = process.env, timeoutMs = 1500 } = {}) {
  const ollamaBase = String(env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const [rows, models] = await Promise.all([psRows(), readOllamaModels(ollamaBase, timeoutMs)]);
  const codeRoot = String(env.BUYDY_AGENT_CODE || "");
  const cpus = os.cpus().length || 1;
  return {
    system: {
      totalMemBytes: os.totalmem(),
      freeMemBytes: os.freemem(),
      load1: os.loadavg()[0],
      cpus,
      uptimeSec: os.uptime(),
    },
    agent: sum(rows.filter((row) => isAgentProcess(row.command, codeRoot))),
    ollama: sum(rows.filter((row) => /ollama/i.test(row.command))),
    models,
    serverUptimeSec: process.uptime(),
  };
}
