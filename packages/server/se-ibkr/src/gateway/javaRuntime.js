import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const JAVA_BIN = process.platform === "win32" ? "java.exe" : "java";

function findLocalBundledJava(installDir) {
  if (!installDir) return null;
  const jreDir = path.join(installDir, "jre");
  if (!fs.existsSync(jreDir)) return null;
  for (const entry of fs.readdirSync(jreDir)) {
    const candidateMac = path.join(jreDir, entry, "Contents", "Home", "bin", "java");
    if (fs.existsSync(candidateMac)) return candidateMac;
    const candidatePlain = path.join(jreDir, entry, "bin", JAVA_BIN);
    if (fs.existsSync(candidatePlain)) return candidatePlain;
  }
  return null;
}

/** macOS `java_home` JDK, without touching the `/usr/bin/java` GUI stub. */
function macJavaHomeBin() {
  if (process.platform !== "darwin" || !fs.existsSync("/usr/libexec/java_home")) return null;
  try {
    const javaHome = execFileSync("/usr/libexec/java_home", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 3000,
    }).trim();
    return javaHome ? path.join(javaHome, "bin", "java") : null;
  } catch {
    // No system JDK registered in macOS java_home
    return null;
  }
}

/** `java -version` succeeds (or prints a version on stderr while exiting non-zero). */
function javaBinaryWorks(bin) {
  try {
    execFileSync(bin, ["-version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 4000,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    return String(err?.stderr || "").includes("version");
  }
}

/**
 * Safely checks whether a working Java runtime (`java`) is available without
 * triggering the macOS `/usr/bin/java` GUI prompt stub.
 *
 * @param {{ installDir?: string }} [options]
 */
export function checkJavaRuntime(options = {}) {
  const bundled = findLocalBundledJava(options.installDir);
  const javaHomeBin = macJavaHomeBin();
  const candidates = [
    ...(bundled ? [bundled] : []),
    "/opt/homebrew/opt/openjdk/bin/java",
    "/usr/local/opt/openjdk/bin/java",
    ...(javaHomeBin ? [javaHomeBin] : []),
  ];

  for (const bin of candidates) {
    if (fs.existsSync(bin) && javaBinaryWorks(bin)) {
      return { ok: true, javaBin: bin };
    }
  }

  return {
    ok: false,
    javaBin: null,
    hint: "Run `yarn ibkr:setup` to auto-download portable JRE 21 into .ibkr-gateway/jre.",
  };
}
