import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { sshFailureReason, sshStderrLine } from "../../src/security/sshFailureReason.js";

describe("sshFailureReason", () => {
  it("names the failure from ssh's stderr", () => {
    const cases = [
      [
        "ssh: Could not resolve hostname buydy-droplet-nyc1: nodename nor servname provided",
        "dns_unresolved",
      ],
      ["ssh: connect to host 1.2.3.4 port 22: Network is unreachable", "network_unreachable"],
      ["ssh: connect to host 1.2.3.4 port 22: Operation timed out", "connect_timeout"],
      ["ssh: connect to host 1.2.3.4 port 22: Connection refused", "sshd_refused"],
      ["Host key verification failed.", "host_key_mismatch"],
      ["agent@1.2.3.4: Permission denied (publickey).", "auth_denied"],
      ["bind [127.0.0.1]:27017: Address already in use", "local_port_busy"],
    ];
    for (const [stderr, reason] of cases) {
      assert.equal(sshFailureReason({ stderr: Buffer.from(stderr) }), reason, stderr);
    }
  });

  it("falls back to the exec timeout, then to ssh_failed", () => {
    assert.equal(sshFailureReason({ signal: "SIGTERM" }), "ssh_timeout");
    assert.equal(sshFailureReason({}), "ssh_failed");
  });

  it("keeps the last stderr line for the log", () => {
    assert.equal(
      sshStderrLine({ stderr: "warning\nssh: Connection refused\n\n" }),
      "ssh: Connection refused"
    );
    assert.equal(sshStderrLine({}), null);
  });
});
