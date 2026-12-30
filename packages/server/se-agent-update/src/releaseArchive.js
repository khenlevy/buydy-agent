// Single job: pack an installed release tree into one file, and restore its workspace links after
// unpacking. Workspace links are left out of the file because Windows stores them as junctions to
// the build machine's paths; they are made again on the user's machine.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { releaseAssetName, releasePlatformKey, sha256OfFile } from "./releaseAssets.js";

/** Paths, relative to the release root, that never go into a release file. */
export const RELEASE_ARCHIVE_EXCLUDES = Object.freeze([
  ".git",
  ".env",
  ".yarn/cache",
  ".yarn/install-state.gz",
  "node_modules/@buydy",
]);

/**
 * Pack `root` (installed with its node_modules) into `outDir/buydy-agent-<key>.tar.gz`.
 *
 * @returns {{ file: string, name: string, sha256: string, key: string }}
 */
export function packRelease({ root, outDir, key = releasePlatformKey() }) {
  if (!fs.existsSync(path.join(root, "node_modules"))) {
    throw new Error(`packRelease needs an installed tree; ${root} has no node_modules.`);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const name = releaseAssetName(key);
  const file = path.join(path.resolve(outDir), name);
  const excludes = [...RELEASE_ARCHIVE_EXCLUDES, path.relative(root, file)].flatMap((rel) => [
    "--exclude",
    `./${rel.split(path.sep).join("/")}`,
  ]);
  // Relative paths: GNU tar on Windows reads "C:" as a remote host.
  const res = spawnSync("tar", ["-czf", path.relative(root, file), ...excludes, "."], {
    cwd: root,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`tar failed packing ${root}: ${(res.stderr || res.stdout || "").trim()}`);
  }
  return { file, name, sha256: sha256OfFile(file), key };
}

/**
 * Link every workspace of `root` under `root/node_modules/<name>`, as `yarn install` would:
 * a relative symlink on macOS, a junction on Windows. Existing links are replaced.
 *
 * @returns {string[]} the linked package names
 */
export function linkWorkspaces(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const linked = [];
  for (const rel of pkg.workspaces || []) {
    const dir = path.join(root, rel);
    const manifest = path.join(dir, "package.json");
    if (!fs.existsSync(manifest)) continue;
    const { name } = JSON.parse(fs.readFileSync(manifest, "utf8"));
    const link = path.join(root, "node_modules", ...name.split("/"));
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.rmSync(link, { recursive: true, force: true });
    if (process.platform === "win32") fs.symlinkSync(dir, link, "junction");
    else fs.symlinkSync(path.relative(path.dirname(link), dir), link, "dir");
    linked.push(name);
  }
  return linked;
}
