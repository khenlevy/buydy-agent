import fs from "node:fs";
import path from "node:path";
import logger from "@buydy/se-logger";
import { readZipEntry } from "./zipArchive.js";

const VERTX_TARGET_CLASSES = [
  "io/vertx/core/net/NetServerOptions.class",
  "io/vertx/core/http/impl/HttpServerImpl.class",
  "io/vertx/core/net/impl/NetServerImpl.class",
];

/** Java class-file UTF8 constant entries (tag 0x01 + u2 length + bytes). */
const WILDCARD_HOST_CONSTANT = Buffer.from([0x01, 0x00, 0x07, ...Buffer.from("0.0.0.0")]);
const LOOPBACK_HOST_CONSTANT = Buffer.from([0x01, 0x00, 0x09, ...Buffer.from("127.0.0.1")]);

/**
 * Overrides Vert.x's `DEFAULT_HOST = "0.0.0.0"` constant in `.ibkr-gateway/root/io/vertx/...`
 * (which precedes `build/lib/runtime/vertx-core-3.5.0.jar` on the classpath) so the OS kernel
 * TCP socket binds strictly to `127.0.0.1:5055` rather than `*:5055`.
 *
 * @param {string} installDir
 */
export function patchVertxLoopbackBindClasses(installDir) {
  const vertxJar = path.join(installDir, "build", "lib", "runtime", "vertx-core-3.5.0.jar");
  if (!fs.existsSync(vertxJar)) return;

  for (const relClassPath of VERTX_TARGET_CLASSES) {
    try {
      const rawBuf = readZipEntry(vertxJar, relClassPath);
      const idx = rawBuf.indexOf(WILDCARD_HOST_CONSTANT);
      if (idx < 0) continue;
      const patched = Buffer.concat([
        rawBuf.subarray(0, idx),
        LOOPBACK_HOST_CONSTANT,
        rawBuf.subarray(idx + WILDCARD_HOST_CONSTANT.length),
      ]);
      const outPath = path.join(installDir, "root", relClassPath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, patched);
    } catch (error) {
      // The start checks the real socket and stops a gateway that is not on loopback.
      logger.warn("[ibkr:setup] could not patch a gateway class to loopback", {
        action: "gatewayLoopbackPatchFailed",
        reason: "class_patch_failed",
        classPath: relClassPath,
        error: error?.message || String(error),
      });
    }
  }
}
