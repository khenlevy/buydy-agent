// Single job: remember which system tools the one-line installer added, so Uninstall removes those
// and leaves tools the user already had. The record lives outside the agent's home so a reinstall
// of the agent keeps it, and Uninstall reads it before deleting anything.
import fs from "node:fs";
import path from "node:path";
import { customerInstallHome } from "@buydy/se-agent-profile";

const MANAGERS = new Set(["brew", "winget"]);

function recordPath(env) {
  return `${customerInstallHome(env)}-tools.json`;
}

/**
 * Parse the installer's `BUYDY_ADDED_TOOLS` (`brew:node@24 ollama`, `winget:Ollama.Ollama`).
 *
 * @returns {{ manager: string, ids: string[] } | null}
 */
export function parseAddedTools(value) {
  const match = /^(\w+):(.*)$/.exec(String(value || "").trim());
  if (!match || !MANAGERS.has(match[1])) return null;
  const ids = match[2].split(/\s+/).filter(Boolean);
  // Package ids only; anything else means the value did not come from the installer.
  if (!ids.every((id) => /^[\w@.+-]+$/.test(id))) return null;
  return { manager: match[1], ids };
}

/** @returns {{ manager: string | null, ids: string[] }} */
export function readAddedTools(env = process.env) {
  try {
    const saved = JSON.parse(fs.readFileSync(recordPath(env), "utf8"));
    if (MANAGERS.has(saved.manager) && Array.isArray(saved.ids)) return saved;
  } catch {
    // No record: this install added no tools, or it predates the record.
  }
  return { manager: null, ids: [] };
}

/** Add this run's tools to the record; a rerun that adds nothing keeps the first run's list. */
export function recordAddedTools(value, env = process.env) {
  const parsed = parseAddedTools(value);
  if (!parsed) return readAddedTools(env);
  const saved = readAddedTools(env);
  const ids = [...new Set([...(saved.manager === parsed.manager ? saved.ids : []), ...parsed.ids])];
  const next = { manager: parsed.manager, ids };
  fs.mkdirSync(path.dirname(recordPath(env)), { recursive: true });
  fs.writeFileSync(recordPath(env), `${JSON.stringify(next)}\n`);
  return next;
}

/** Delete the record (the last step of Uninstall). */
export function forgetAddedTools(env = process.env) {
  fs.rmSync(recordPath(env), { force: true });
}
