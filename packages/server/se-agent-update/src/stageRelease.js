import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { customerReleaseDir } from "@buydy/se-agent-profile";

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} failed: ${(res.stderr || res.stdout || "").trim()}`);
  }
}

/**
 * Download and install one release into releases/<sha>. The running worker is not touched.
 */
export async function stageRelease(options = {}) {
  const env = options.env || process.env;
  const sha = String(options.sha || "").trim();
  if (!sha) throw new Error("stageRelease needs a sha.");
  const dest = options.dest || customerReleaseDir(sha, env);
  if (fs.existsSync(path.join(dest, ".buydy-source-sha"))) {
    const staged = fs.readFileSync(path.join(dest, ".buydy-source-sha"), "utf8").trim();
    if (staged === sha && fs.existsSync(path.join(dest, "package.json"))) return dest;
  }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });

  if (typeof options.extractTo === "function") {
    await options.extractTo(dest);
  } else {
    const fetchImpl = options.fetchImpl || fetch;
    const url =
      options.archiveUrl ||
      "https://github.com/khenlevy/buydy-agent/archive/refs/heads/main.tar.gz";
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Release download failed (${res.status}).`);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-agent-archive-"));
    const archive = path.join(tmp, "release.tar.gz");
    fs.writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
    run("tar", ["-xzf", archive, "-C", dest, "--strip-components", "1"]);
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const stagedSha = fs.readFileSync(path.join(dest, ".buydy-source-sha"), "utf8").trim();
  if (stagedSha !== sha) {
    fs.rmSync(dest, { recursive: true, force: true });
    throw new Error(`Staged release sha ${stagedSha || "missing"} does not match ${sha}.`);
  }
  if (options.install !== false) {
    const install = options.installFn || ((dir) => run("yarn", ["install", "--immutable"], dir));
    install(dest);
  }
  return dest;
}
