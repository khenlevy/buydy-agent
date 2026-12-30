import fs from "node:fs";
import path from "node:path";
import { customerCurrentPath } from "@buydy/se-agent-profile";

export const RELEASE_MANIFEST_URL =
  "https://raw.githubusercontent.com/khenlevy/buydy-agent/main/release.json";

export function readCurrentSha(env = process.env) {
  try {
    return fs.readFileSync(path.join(customerCurrentPath(env), ".buydy-source-sha"), "utf8").trim();
  } catch {
    // A missing current release means the launcher still needs to bootstrap.
    return "";
  }
}

export async function readReleaseManifest(options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const url = options.url || RELEASE_MANIFEST_URL;
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`Release manifest request failed (${res.status}).`);
  }
  const body = await res.json();
  const sha = String(body?.sha || "").trim();
  if (!sha) throw new Error("Release manifest is missing sha.");
  return {
    sha,
    publishedAt: body.publishedAt || null,
    minNode: body.minNode || "24.0.0",
    minLauncherVersion: body.minLauncherVersion || "1.0.0",
    notes: body.notes || "",
    model: body.model || null,
    assets: body.assets && typeof body.assets === "object" ? body.assets : {},
  };
}

export async function checkForUpdate(options = {}) {
  const env = options.env || process.env;
  const currentSha = options.currentSha ?? readCurrentSha(env);
  const manifest = await readReleaseManifest(options);
  return {
    currentSha,
    manifest,
    updateAvailable: Boolean(manifest.sha && manifest.sha !== currentSha),
  };
}
