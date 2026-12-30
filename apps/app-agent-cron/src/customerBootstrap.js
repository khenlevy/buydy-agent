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
import { linkWorkspaces, swapCurrent } from "@buydy/se-agent-update";

/** Copy a release tree. A prebuilt release keeps its node_modules; a git checkout installs its own. */
function copyDir(src, dest, { withDependencies = false } = {}) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (source) => {
      const base = path.basename(source);
      if (base === "node_modules") return withDependencies;
      // Workspace links point at the source tree; they are made again in the copy.
      if (base === "@buydy" && path.basename(path.dirname(source)) === "node_modules") return false;
      return base !== ".git" && base !== ".env";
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
 * Install a release tree into the stable home: the launcher, one release, and `current`. A git
 * checkout installs dependencies; a prebuilt release (`prebuilt`, from the one-line installer)
 * already carries them. Later runs reuse the home. data/.env is never overwritten; a first run
 * seeds it from `.env.example`.
 */
export function bootstrapCustomerInstall(cloneRoot, env = process.env, options = {}) {
  const install = customerInstallHome(env);
  const data = customerDataHome(env);
  const launcher = customerLauncherDir(env);
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(data, "logs"), { recursive: true });
  const envFile = path.join(data, ".env");
  const cloneEnv = path.join(cloneRoot, ".env");
  const example = path.join(cloneRoot, ".env.example");
  if (!fs.existsSync(envFile) && fs.existsSync(cloneEnv)) {
    fs.copyFileSync(cloneEnv, envFile);
  } else if (!fs.existsSync(envFile) && fs.existsSync(example)) {
    fs.copyFileSync(example, envFile);
    fs.chmodSync(envFile, 0o600);
  }
  const copy = { withDependencies: options.prebuilt === true };
  // The launcher is replaced on every install, so a new installer also brings a new launcher.
  if (copy.withDependencies) fs.rmSync(launcher, { recursive: true, force: true });
  copyDir(cloneRoot, launcher, copy);
  const shaFile = path.join(cloneRoot, ".buydy-source-sha");
  const sha = fs.existsSync(shaFile) ? fs.readFileSync(shaFile, "utf8").trim() : "local";
  const release = customerReleaseDir(sha, env);
  if (!fs.existsSync(path.join(release, "package.json"))) {
    copyDir(cloneRoot, release, copy);
  }
  if (copy.withDependencies) for (const dir of [launcher, release]) linkWorkspaces(dir);
  const installs = options.install === false || copy.withDependencies ? [] : [launcher, release];
  for (const dir of installs) {
    if (!fs.existsSync(path.join(dir, "node_modules"))) {
      installDependencies(dir, env, options.spawn || spawnSync);
    }
  }
  if (!fs.existsSync(customerCurrentPath(env)) || copy.withDependencies) {
    swapCurrent(release, env);
  }
  return { install, data, launcher, release, sha };
}
