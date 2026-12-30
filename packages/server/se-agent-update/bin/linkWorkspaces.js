#!/usr/bin/env node
// Remake the workspace links of an unpacked release file, before anything in it imports @buydy/*.
// The one-line installers run this first.
//   node packages/server/se-agent-update/bin/linkWorkspaces.js <release-dir>
import path from "node:path";
import { linkWorkspaces } from "../src/releaseArchive.js";

const [root] = process.argv.slice(2);
if (!root) {
  process.stderr.write("usage: linkWorkspaces.js <release-dir>\n");
  process.exit(2);
}
linkWorkspaces(path.resolve(root));
