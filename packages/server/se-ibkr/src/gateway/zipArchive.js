import { execFileSync } from "node:child_process";
import path from "node:path";

/** Windows ships bsdtar, which reads zip files. The full path avoids a GNU tar on PATH. */
function windowsTar() {
  return path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe");
}

/** Unpack a zip into an existing folder. */
export function extractZip(zipPath, targetDir) {
  if (process.platform === "win32") {
    execFileSync(windowsTar(), ["-xf", zipPath, "-C", targetDir], {
      stdio: "inherit",
    });
    return;
  }
  execFileSync("unzip", ["-q", "-o", zipPath, "-d", targetDir], {
    stdio: "inherit",
  });
}

/** The bytes of one entry of a zip or jar. Throws when the entry is missing. */
export function readZipEntry(zipPath, entry) {
  return process.platform === "win32"
    ? execFileSync(windowsTar(), ["-xOf", zipPath, entry])
    : execFileSync("unzip", ["-p", zipPath, entry]);
}
