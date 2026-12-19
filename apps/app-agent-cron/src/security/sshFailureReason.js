// Names why the agent's ssh tunnel command failed, from ssh's own stderr.

const SSH_FAILURE_REASONS = Object.freeze([
  [/could not resolve hostname|nodename nor servname|name or service not known/i, "dns_unresolved"],
  [/network is unreachable|no route to host/i, "network_unreachable"],
  [/timed out/i, "connect_timeout"],
  [/connection refused/i, "sshd_refused"],
  [/host key verification failed|remote host identification has changed/i, "host_key_mismatch"],
  [/permission denied/i, "auth_denied"],
  [
    /address already in use|cannot listen to port|could not request local forwarding/i,
    "local_port_busy",
  ],
  [/connection (closed|reset)/i, "connection_closed"],
]);

/**
 * snake_case reason for a failed `ssh` run: from its stderr, else `ssh_timeout` when the
 * process was killed by the exec timeout, else `ssh_failed`.
 *
 * @param {{ stderr?: Buffer|string, signal?: string|null, code?: string }} error
 */
export function sshFailureReason(error = {}) {
  const text = String(error?.stderr || "");
  for (const [pattern, reason] of SSH_FAILURE_REASONS) {
    if (pattern.test(text)) return reason;
  }
  if (error?.signal === "SIGTERM" || error?.code === "ETIMEDOUT") return "ssh_timeout";
  return "ssh_failed";
}

/** ssh's last non-empty stderr line, trimmed, for the log (it names the host, never a secret). */
export function sshStderrLine(error = {}) {
  const lines = String(error?.stderr || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return (lines.at(-1) || "").slice(0, 300) || null;
}
