import fs from "node:fs";
import path from "node:path";
import { resolveIbkrSafetyStatePath } from "./ibkrSafetyGuard.js";

export function resolveIbkrConidSymbolPath(customPath) {
  if (customPath === false || customPath === null) return null;
  if (typeof customPath === "string" && customPath.trim()) return customPath.trim();
  const safety = resolveIbkrSafetyStatePath();
  return safety ? path.join(path.dirname(safety), "ibkr-conid-symbols.json") : null;
}

export function loadIbkrConidSymbols(filePath) {
  const map = new Map();
  if (!filePath || !fs.existsSync(filePath)) return map;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const rows = parsed && typeof parsed === "object" ? parsed.symbols || parsed : null;
    if (!rows || typeof rows !== "object") return map;
    for (const [conid, symbol] of Object.entries(rows)) {
      const id = Number(conid);
      const sym = String(symbol || "")
        .trim()
        .toUpperCase();
      if (Number.isFinite(id) && id > 0 && sym) map.set(id, sym);
    }
  } catch {
    return map;
  }
  return map;
}

export function saveIbkrConidSymbol(filePath, conid, symbol) {
  if (!filePath) return null;
  const id = Number(conid);
  const sym = String(symbol || "")
    .trim()
    .toUpperCase();
  if (!Number.isFinite(id) || id <= 0 || !sym) return null;
  const prev = loadIbkrConidSymbols(filePath);
  prev.set(id, sym);
  const symbols = {};
  for (const [key, value] of prev.entries()) symbols[String(key)] = value;
  const next = { updatedAt: new Date().toISOString(), symbols };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, filePath);
  return next;
}
