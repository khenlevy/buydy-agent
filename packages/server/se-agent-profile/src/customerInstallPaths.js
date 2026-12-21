import os from "node:os";
import path from "node:path";

/** Stable customer install root. Owner checkouts do not use this. */
export function customerInstallHome(env = process.env, platform = process.platform) {
  const explicit = String(env?.BUYDY_AGENT_INSTALL || "").trim();
  if (explicit) return path.resolve(explicit);
  if (platform === "win32") {
    const local =
      String(env?.LOCALAPPDATA || "").trim() || path.join(os.homedir(), "AppData", "Local");
    return path.join(local, "buydy-agent");
  }
  return path.join(os.homedir(), ".buydy-agent");
}

export function customerDataHome(env = process.env, platform = process.platform) {
  return path.join(customerInstallHome(env, platform), "data");
}

export function customerLauncherDir(env = process.env, platform = process.platform) {
  return path.join(customerInstallHome(env, platform), "launcher");
}

export function customerReleasesDir(env = process.env, platform = process.platform) {
  return path.join(customerInstallHome(env, platform), "releases");
}

export function customerReleaseDir(sha, env = process.env, platform = process.platform) {
  return path.join(customerReleasesDir(env, platform), String(sha || "").trim());
}

export function customerCurrentPath(env = process.env, platform = process.platform) {
  return path.join(customerInstallHome(env, platform), "current");
}

export function customerUpdateStatusPath(env = process.env, platform = process.platform) {
  return path.join(customerDataHome(env, platform), "update-status.json");
}

/** Release tree the worker runs from. Data stays in BUYDY_AGENT_HOME. */
export function customerCodeRoot(env = process.env) {
  const explicit = String(env?.BUYDY_AGENT_CODE || "").trim();
  if (explicit) return path.resolve(explicit);
  return "";
}
