// Single job: put one prebuilt release into releases/<sha>, checked against its checksum.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customerReleaseDir } from "@buydy/se-agent-profile";
import { linkWorkspaces } from "./releaseArchive.js";
import { assertChecksum, releaseAssetFor, releasePlatformKey } from "./releaseAssets.js";

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed: ${(res.stderr || res.stdout || "").trim()}`);
  }
}

/** Download a release file to a temp path. */
async function download(url, fetchImpl) {
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`Release download failed (${res.status}).`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-agent-release-"));
  const file = path.join(tmp, "release.tar.gz");
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

/**
 * Unpack a checked release file into `dest`. The file carries its dependencies, so nothing is
 * installed on the user's machine.
 */
export function extractRelease(archive, expectedSha256, dest) {
  assertChecksum(archive, expectedSha256);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  // Relative path: GNU tar on Windows reads "C:" as a remote host.
  run("tar", ["-xzf", path.relative(dest, archive)], dest);
  linkWorkspaces(dest);
  return dest;
}

/**
 * Stage one release from the manifest into releases/<sha>. The running worker is not touched.
 *
 * @param {{ manifest: { sha: string, assets: object }, env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, platformKey?: string, dest?: string }} options
 */
export async function stageRelease(options = {}) {
  const env = options.env || process.env;
  const sha = String(options.manifest?.sha || "").trim();
  if (!sha) throw new Error("stageRelease needs the release manifest.");
  const dest = options.dest || customerReleaseDir(sha, env);
  const shaFile = path.join(dest, ".buydy-source-sha");
  if (fs.existsSync(shaFile) && fs.readFileSync(shaFile, "utf8").trim() === sha) return dest;

  const asset = releaseAssetFor(options.manifest, options.platformKey || releasePlatformKey());
  const archive = await download(asset.url, options.fetchImpl || fetch);
  try {
    extractRelease(archive, asset.sha256, dest);
  } finally {
    fs.rmSync(path.dirname(archive), { recursive: true, force: true });
  }
  const staged = fs.existsSync(shaFile) ? fs.readFileSync(shaFile, "utf8").trim() : "";
  if (staged !== sha) {
    fs.rmSync(dest, { recursive: true, force: true });
    throw new Error(`Staged release sha ${staged || "missing"} does not match ${sha}.`);
  }
  return dest;
}
