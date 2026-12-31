// Single job: tell whether a module is the script Node was started with.
// Node loads the main module by its real path, so `import.meta.url` names the real file while
// `process.argv[1]` keeps the path as typed. On a client those differ: the login item starts the
// launcher through the `current` symlink, and macOS temp folders sit under the `/var` link. A plain
// path comparison then says "not started directly" and the script exits 0 having done nothing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function realPath(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    // A path that does not exist cannot be this module; compare it as given.
    return path.resolve(file);
  }
}

/**
 * @param {string} moduleUrl `import.meta.url` of the caller
 * @param {string} [argvPath] defaults to `process.argv[1]`
 */
export function isMainModule(moduleUrl, argvPath = process.argv[1]) {
  if (!argvPath) return false;
  return realPath(argvPath) === realPath(fileURLToPath(moduleUrl));
}
