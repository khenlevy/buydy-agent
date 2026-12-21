import fs from "node:fs";
import path from "node:path";
import { customerCurrentPath, customerReleasesDir } from "@buydy/se-agent-profile";

function linkType() {
  return process.platform === "win32" ? "junction" : "dir";
}

function removeLink(linkPath) {
  try {
    fs.unlinkSync(linkPath);
  } catch (err) {
    if (err?.code !== "ENOENT") {
      fs.rmdirSync(linkPath);
    }
  }
}

function replaceLink(currentPath, targetPath) {
  const nextPath = `${currentPath}.next`;
  removeLink(nextPath);
  fs.symlinkSync(path.resolve(targetPath), nextPath, linkType());
  removeLink(currentPath);
  fs.renameSync(nextPath, currentPath);
}

export function swapCurrent(targetPath, env = process.env) {
  const currentPath = customerCurrentPath(env);
  fs.mkdirSync(path.dirname(currentPath), { recursive: true });
  replaceLink(currentPath, targetPath);
  return currentPath;
}

export function rollbackCurrent(previousPath, env = process.env) {
  return swapCurrent(previousPath, env);
}

export function pruneReleases(keepShas, env = process.env) {
  const root = customerReleasesDir(env);
  if (!fs.existsSync(root)) return [];
  const keep = new Set((keepShas || []).map((sha) => String(sha)));
  const removed = [];
  for (const name of fs.readdirSync(root)) {
    if (keep.has(name)) continue;
    fs.rmSync(path.join(root, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
