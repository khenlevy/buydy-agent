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
            .map((line) =>
              line.trim().match(/^(\d+)\s+(\d+)\s+([\d.]+)\s+(.*)$/),
            )
            .filter(Boolean)
            .map(([, pid, rss, cpu, command]) => ({
              pid: Number(pid),
              rssBytes: Number(rss) * 1024,
              cpuPct: Number(cpu),
              command,
            })),
        );
      },
    );
  });
}

function commandOutput(file) {
  return new Promise((resolve) => {
    execFile(file, [], (err, out) => resolve(err ? "" : String(out)));
  });
}

/**
 * Memory in use as Activity Monitor counts it: app, wired and compressed pages. `os.freemem()` on
 * macOS leaves out the file cache, which macOS gives back on demand, so it reads 99% on any Mac.
 */
export function macUsedMemBytes(vmStat) {
  const pageSize = Number(vmStat.match(/page size of (\d+) bytes/)?.[1]);
  const pages = [
    "Anonymous pages",
    "Pages wired down",
    "Pages occupied by compressor",
  ].map((name) => Number(vmStat.match(new RegExp(`${name}:\\s+(\\d+)`))?.[1]));
  const used = pageSize * pages.reduce((total, count) => total + count, 0);
  return Number.isFinite(used) ? used : null;
}

async function freeMemBytes() {
  if (process.platform !== "darwin") return os.freemem();
  const used = macUsedMemBytes(await commandOutput("vm_stat"));
  return used == null ? os.freemem() : Math.max(0, os.totalmem() - used);
}

function sum(rows) {
  return rows.reduce(
    (acc, row) => ({
      rssBytes: acc.rssBytes + row.rssBytes,
      cpuPct: acc.cpuPct + row.cpuPct,
      count: acc.count + 1,
    }),
    { rssBytes: 0, cpuPct: 0, count: 0 },
  );
}

/** The agent's processes: this server, the trader, the launcher and the tray helper. */
export function isAgentProcess(command, codeRoot) {
  // The program itself, not a shell or editor that only names these paths in its arguments.
  if (/^\S*tray_(darwin|windows)/.test(command)) return true;
  if (!/^\S*node(\.exe)?\s/.test(command)) return false;
  // An install runs from `<install>/releases/<sha>` and its launcher from `<install>/current`.
  const install = codeRoot.split(/[\\/]releases[\\/]/)[0];
  return install
    ? command.includes(install)
    : /app-agent-cron|app-agent-web/.test(command);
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
export async function readMachineStatus({
  env = process.env,
  timeoutMs = 1500,
} = {}) {
  const ollamaBase = String(
    env.OLLAMA_BASE_URL || "http://127.0.0.1:11434",
  ).replace(/\/+$/, "");
  const [rows, models, freeMem] = await Promise.all([
    psRows(),
    readOllamaModels(ollamaBase, timeoutMs),
    freeMemBytes(),
  ]);
  const codeRoot = String(env.BUYDY_AGENT_CODE || "");
  const cpus = os.cpus().length || 1;
  return {
    system: {
      totalMemBytes: os.totalmem(),
      freeMemBytes: freeMem,
      load1: os.loadavg()[0],
      cpus,
      uptimeSec: os.uptime(),
    },
    agent: sum(rows.filter((row) => isAgentProcess(row.command, codeRoot))),
    ollama: sum(rows.filter((row) => /^\S*ollama/i.test(row.command))),
    models,
    serverUptimeSec: process.uptime(),
  };
}
