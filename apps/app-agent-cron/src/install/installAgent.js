#!/usr/bin/env node
// Single job: finish a one-line install from an unpacked, checked release. The shell installer
// (install.sh / install.ps1) puts the system tools in place and calls this.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { localMacDeployConfig } from "../../deployConfig.js";
import { bootstrapCustomerInstall } from "../customerBootstrap.js";
import { recordAddedTools } from "./addedTools.js";
import { registerLoginItem } from "./loginItem.js";

const RELEASE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

/** The local model, pulled once; Ollama skips it when it is already there. */
export function pullModel(model = localMacDeployConfig.defaultModel, spawn = spawnSync) {
  const res = spawn("ollama", ["pull", model], { stdio: "inherit" });
  if (res.error?.code === "ENOENT") {
    throw new Error("Ollama is not installed. Run the installer again; it installs Ollama first.");
  }
  if (res.status !== 0) {
    throw new Error(
      `ollama pull ${model} failed. Check the internet connection and run the installer again.`
    );
  }
}

/**
 * Install the release at `releaseRoot` into the agent's home and start it at login and now.
 *
 * @param {{ releaseRoot?: string, env?: NodeJS.ProcessEnv, pull?: Function, register?: Function }} [options]
 */
export function installAgent(options = {}) {
  const env = options.env || process.env;
  recordAddedTools(env.BUYDY_ADDED_TOOLS, env);
  (options.pull || pullModel)();
  const boot = bootstrapCustomerInstall(options.releaseRoot || RELEASE_ROOT, env, {
    prebuilt: true,
  });
  const login = (options.register || registerLoginItem)({ env });
  return { ...boot, login };
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) {
  try {
    const result = installAgent();
    process.stdout.write(
      `Buydy agent ${result.sha.slice(0, 8)} is installed in ${result.install} and starts at login.\nThe Buydy icon is in the menu bar; the agent page opens to finish setup.\n`
    );
  } catch (err) {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  }
}
