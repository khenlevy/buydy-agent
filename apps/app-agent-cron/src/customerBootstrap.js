import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  customerCurrentPath,
  customerDataHome,
  customerInstallHome,
  customerLauncherDir,
  customerReleaseDir,
} from "@buydy/se-agent-profile";
import { swapCurrent } from "@buydy/se-agent-update";

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (source) => {
      const base = path.basename(source);
      return base !== "node_modules" && base !== ".git" && base !== ".env";
    },
  });
}

/**
 * The Yarn that started this process (`yarn start` sets npm_execpath), else `yarn` on PATH.
 * @returns {{ command: string, args: string[] }}
 */
export function yarnCommand(env = process.env) {
  const execPath = String(env.npm_execpath || "");
  if (/yarn/i.test(path.basename(execPath)) && /\.(c?js|mjs)$/.test(execPath)) {
    return { command: process.execPath, args: [execPath] };
  }
  return { command: "yarn", args: [] };
}

/** `yarn install --immutable` in `dir`. A failure says what to do in one sentence. */
export function installDependencies(dir, env = process.env, spawn = spawnSync) {
  const yarn = yarnCommand(env);
  const res = spawn(yarn.command, [...yarn.args, "install", "--immutable"], {
    cwd: dir,
    env,
    encoding: "utf8",
    shell: process.platform === "win32" && yarn.command === "yarn",
  });
  if (res.error?.code === "ENOENT") {
    throw new Error("Yarn was not found. Run corepack enable, then yarn start again.");
  }
  if (res.status !== 0) {
    const detail = String(res.stderr || res.stdout || "")
      .trim()
      .split("\n")
      .slice(-3)
      .join(" ");
    throw new Error(
      `Installing the agent in ${dir} failed. Check your internet connection and run yarn start again.${detail ? ` (${detail})` : ""}`
    );
  }
}

/**
 * First start from a git clone installs the launcher and seeds one release.
 * Later starts reuse the stable home. data/.env is never overwritten.
 */
export function bootstrapCustomerInstall(cloneRoot, env = process.env, options = {}) {
  const install = customerInstallHome(env);
  const data = customerDataHome(env);
  const launcher = customerLauncherDir(env);
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const envFile = path.join(data, ".env");
  const cloneEnv = path.join(cloneRoot, ".env");
  if (!fs.existsSync(envFile) && fs.existsSync(cloneEnv)) {
    fs.copyFileSync(cloneEnv, envFile);
  }
  copyDir(cloneRoot, launcher);
  const shaFile = path.join(cloneRoot, ".buydy-source-sha");
  const sha = fs.existsSync(shaFile) ? fs.readFileSync(shaFile, "utf8").trim() : "local";
  const release = customerReleaseDir(sha, env);
  if (!fs.existsSync(path.join(release, "package.json"))) {
    copyDir(cloneRoot, release);
  }
  for (const dir of options.install === false ? [] : [launcher, release]) {
    if (!fs.existsSync(path.join(dir, "node_modules"))) {
      installDependencies(dir, env, options.spawn || spawnSync);
    }
  }
  if (!fs.existsSync(customerCurrentPath(env))) {
    swapCurrent(release, env);
  }
  return { install, data, launcher, release, sha };
}
