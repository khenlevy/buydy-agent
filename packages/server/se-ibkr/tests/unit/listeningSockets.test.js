import assert from "node:assert/strict";
import test from "node:test";
import { classifyListeners, netstatListenLines } from "../../src/index.js";
import { listenerPids } from "../../src/shared/listeningSockets.js";
import { portableJreDownload } from "../../src/gatewayManager.js";

test("process ids come from lsof and netstat rows", () => {
  const lsof =
    "java 41 k 1u IPv4 0x1 0t0 TCP 127.0.0.1:5055 (LISTEN)\njava 41 k 2u IPv6 0x1 0t0 TCP [::1]:5055 (LISTEN)";
  assert.deepEqual(listenerPids(classifyListeners(lsof, 5055).listeners), [41]);
  const netstat = [
    "  TCP    127.0.0.1:5055         0.0.0.0:0              LISTENING       812",
    "  TCP    127.0.0.1:5055         127.0.0.1:60123        ESTABLISHED     812",
    "  TCP    127.0.0.1:60123        127.0.0.1:5055         ESTABLISHED     99",
    "  TCP    127.0.0.1:15055        0.0.0.0:0              LISTENING       7",
  ].join("\r\n");
  const rows = classifyListeners(netstatListenLines(netstat, 5055), 5055);
  assert.equal(rows.exposed.length, 0);
  assert.deepEqual(listenerPids(rows.listeners), [812]);
});

test("portable Java exists for the two systems the agent ships to", () => {
  assert.match(portableJreDownload("darwin", "arm64").url, /mac\/aarch64/);
  assert.match(portableJreDownload("win32", "x64").file, /\.zip$/);
  assert.equal(portableJreDownload("linux", "x64"), null);
});
