// Single job: name, find and verify the prebuilt release file for one operating system.
import { createHash } from "node:crypto";
import fs from "node:fs";

/** The systems a release is built for. A key is `<platform>-<arch>`, as Node names them. */
export const RELEASE_PLATFORMS = Object.freeze(["darwin-arm64", "win32-x64"]);

/** @returns {string} the release key of this machine, e.g. `darwin-arm64` */
export function releasePlatformKey(platform = process.platform, arch = process.arch) {
  return `${platform}-${arch}`;
}

/** File name of one system's release file. */
export function releaseAssetName(key) {
  return `buydy-agent-${key}.tar.gz`;
}

/**
 * The release file for this machine from a manifest's `assets`, or an error that names the
 * systems that do have one.
 *
 * @param {{ assets?: Record<string, { url: string, sha256: string }> }} manifest
 */
export function releaseAssetFor(manifest, key = releasePlatformKey()) {
  const asset = manifest?.assets?.[key];
  if (!asset?.url || !/^[a-f0-9]{64}$/.test(String(asset.sha256 || ""))) {
    const known = Object.keys(manifest?.assets || {}).join(", ") || "none";
    throw new Error(`This release has no build for ${key} (built for: ${known}).`);
  }
  return asset;
}

/** SHA-256 of a file, hex. */
export function sha256OfFile(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/** Throws when the file is not the one the manifest names. */
export function assertChecksum(filePath, expected) {
  const actual = sha256OfFile(filePath);
  if (actual !== String(expected).toLowerCase()) {
    throw new Error(
      `The downloaded release does not match its checksum (got ${actual.slice(0, 12)}, expected ${String(expected).slice(0, 12)}). Nothing was installed.`
    );
  }
}
