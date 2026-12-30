#!/usr/bin/env node
// Pack an installed public-agent stage into this system's release file plus its checksum file.
// Run from the installed stage on each OS by the publish workflow.
//   node packages/server/se-agent-update/bin/packRelease.js <stage-dir> <out-dir>
import fs from "node:fs";
import path from "node:path";
import { packRelease } from "../src/releaseArchive.js";

const [stage, outDir] = process.argv.slice(2);
if (!stage || !outDir) {
  process.stderr.write("usage: packRelease.js <stage-dir> <out-dir>\n");
  process.exit(2);
}
const packed = packRelease({ root: path.resolve(stage), outDir: path.resolve(outDir) });
fs.writeFileSync(`${packed.file}.sha256`, `${packed.sha256}  ${packed.name}\n`);
process.stdout.write(`${packed.name} ${packed.sha256}\n`);
