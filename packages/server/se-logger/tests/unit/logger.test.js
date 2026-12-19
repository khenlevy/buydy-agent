import assert from "node:assert/strict";
import test from "node:test";
import logger, { info, warn, error, business, log } from "../../src/logger.js";

/**
 * Capture a single JSON line written to stdout by the logger.
 * @param {() => void} fn
 * @returns {{ time: string, level: string, message: string }}
 */
function captureStdout(fn) {
  let captured = "";
  const orig = process.stdout.write;
  process.stdout.write = (chunk) => {
    captured += chunk;
    return true;
  };
  try {
    fn();
  } finally {
    process.stdout.write = orig;
  }
  return JSON.parse(captured.trim());
}

// --- Level methods produce correct JSON ---

test("info() writes JSON with level=info", () => {
  const out = captureStdout(() => info("hello info"));
  assert.equal(out.level, "info");
  assert.ok(out.message.includes("hello info"));
  assert.ok(out.time);
});

test("warn() writes JSON with level=warn", () => {
  const out = captureStdout(() => warn("hello warn"));
  assert.equal(out.level, "warn");
  assert.ok(out.message.includes("hello warn"));
});

test("error() writes JSON with level=error", () => {
  const out = captureStdout(() => error("hello error"));
  assert.equal(out.level, "error");
  assert.ok(out.message.includes("hello error"));
});

test("business() writes JSON with level=business", () => {
  const out = captureStdout(() => business("biz msg"));
  assert.equal(out.level, "business");
  assert.ok(out.message.includes("biz msg"));
});

test("log() with custom level", () => {
  const out = captureStdout(() => log("custom", "custom msg"));
  assert.equal(out.level, "custom");
});

// --- Meta is included in message ---

test("meta object is appended to message", () => {
  const out = captureStdout(() => info("start", { count: 42 }));
  assert.ok(out.message.includes("42"));
  assert.ok(out.message.includes("count"));
});

test("no meta produces clean message", () => {
  const out = captureStdout(() => info("no meta"));
  assert.equal(out.message, "no meta");
});

// --- Default export has all methods ---

test("default export has info, warn, error, business, debug, log, safe, connection", () => {
  for (const m of ["info", "warn", "error", "business", "debug", "log", "safe", "connection"]) {
    assert.equal(typeof logger[m], "function", `missing ${m}`);
  }
});

// --- Sensitive data filtering ---

test("redacts 'password' key in meta", () => {
  const out = captureStdout(() => info("login", { password: "secret123" }));
  assert.ok(out.message.includes("[REDACTED]"));
  assert.ok(!out.message.includes("secret123"));
});

test("redacts 'token' key in meta", () => {
  const out = captureStdout(() => info("auth", { token: "abc123" }));
  assert.ok(out.message.includes("[REDACTED]"));
});

test("does NOT redact normal keys like 'region' or 'source'", () => {
  const out = captureStdout(() => info("fetch", { region: "no", source: "newsweb" }));
  assert.ok(out.message.includes("no"), "region value should not be redacted");
  assert.ok(out.message.includes("newsweb"), "source value should not be redacted");
});

test("BUG PROBE: does NOT redact 'id' key (would be broken by sessionid bidirectional check)", () => {
  const out = captureStdout(() => info("save", { id: "disc-001" }));
  assert.ok(
    out.message.includes("disc-001"),
    `'id' key value should NOT be redacted, got: ${out.message}`
  );
});

test("BUG PROBE: does NOT redact 'action' key", () => {
  const out = captureStdout(() => info("event", { action: "fetch_started" }));
  assert.ok(out.message.includes("fetch_started"));
});

test("does NOT redact long camelCase action values (log vocabulary)", () => {
  const out = captureStdout(() =>
    info("event", { action: "euronextNoFeedUrlForRegion", region: "it" })
  );
  assert.ok(
    out.message.includes("euronextNoFeedUrlForRegion"),
    `action enum should stay visible: ${out.message}`
  );
  assert.ok(out.message.includes("it"));
});

test("does NOT redact long job names in structured sync summaries", () => {
  const out = captureStdout(() =>
    info("job-sync-summary", { job: "syncMetricsValuationLargeCap", updated: 92 })
  );
  assert.ok(
    out.message.includes("syncMetricsValuationLargeCap"),
    `job name should stay visible: ${out.message}`
  );
});

test("marks long base64-like strings as potential secret", () => {
  const longToken = "abcdefghijklmnopqrstuvwxyz1234567890";
  const out = captureStdout(() => info("test", { description: longToken }));
  assert.ok(out.message.includes("[POTENTIAL_SECRET]"));
});

test("does NOT mark short strings as potential secret", () => {
  const out = captureStdout(() => info("test", { name: "hello" }));
  assert.ok(out.message.includes("hello"));
});

test("keeps shared auth attempt fields visible and still redacts secrets", () => {
  const out = captureStdout(() =>
    business("dashboard.auth_attempt", {
      auth_stage: "failed",
      auth_method: "email",
      auth_surface: "login",
      auth_outcome: "sign_in",
      password_filled: "true",
      terms_checked: "false",
      attempt_id: "0f8fad5b-d9cb-469f-a165-70867728950e",
      visitor_id: "6f1c2b0e-8a4d-4c3e-9b7a-2d5e1f0a9c33",
      mixpanel_distinct_id: "$device:18f2a7b9c3d-0e5f6a7b8c9d0e",
      user_id: "65f1a2b3c4d5e6f708192a3b",
      password: "hunter2",
      auth: "Basic abc",
      "x-auth": "abc",
      auth_token: "abc",
    })
  );
  for (const visible of [
    "auth_stage: 'failed'",
    "auth_method: 'email'",
    "auth_surface: 'login'",
    "auth_outcome: 'sign_in'",
    "password_filled: 'true'",
    "terms_checked: 'false'",
    "0f8fad5b-d9cb-469f-a165-70867728950e",
    "6f1c2b0e-8a4d-4c3e-9b7a-2d5e1f0a9c33",
    "65f1a2b3c4d5e6f708192a3b",
  ]) {
    assert.ok(out.message.includes(visible), `${visible} should stay visible: ${out.message}`);
  }
  assert.ok(!out.message.includes("hunter2"));
  assert.ok(!out.message.includes("Basic abc"));
  assert.ok(!out.message.includes('"abc"'));
});

// --- connection() URL filtering ---

test("connection() redacts password from URL", () => {
  const out = captureStdout(() =>
    logger.connection("db connect", "mongodb://user:s3cret@host:27017/db")
  );
  assert.ok(!out.message.includes("s3cret"), "password should be redacted from URL");
  assert.ok(out.message.includes("[REDACTED]"));
  assert.ok(out.message.includes("host:27017"));
});

// --- Terminal pretty mode (`BU_LOG_TERMINAL_PRETTY`, dv-cd / laptop release) ---

test("BU_LOG_TERMINAL_PRETTY: info writes plain readable line with redaction", (t) => {
  process.env.BU_LOG_TERMINAL_PRETTY = "true";
  t.after(() => delete process.env.BU_LOG_TERMINAL_PRETTY);

  let raw = "";
  const origOut = process.stdout.write;
  process.stdout.write = (chunk) => {
    raw += String(chunk);
    return true;
  };
  try {
    info("deploy step", { host: "x.example.com", password: "nope" });
  } finally {
    process.stdout.write = origOut;
  }

  assert.ok(raw.includes("[info] deploy step"));
  assert.ok(raw.includes("[REDACTED]"));
  assert.ok(raw.includes("x.example.com"));
  assert.ok(
    !raw.trimStart().startsWith('{"'),
    "pretty mode should not emit NDJSON"
  );
});

test("BU_LOG_TERMINAL_PRETTY: warn writes to stderr only", (t) => {
  process.env.BU_LOG_TERMINAL_PRETTY = "true";
  t.after(() => delete process.env.BU_LOG_TERMINAL_PRETTY);

  let outRaw = "";
  let errRaw = "";
  const origOut = process.stdout.write;
  const origErr = process.stderr.write;
  process.stdout.write = (c) => {
    outRaw += String(c);
    return true;
  };
  process.stderr.write = (c) => {
    errRaw += String(c);
    return true;
  };
  try {
    warn("caution tube");
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
  }

  assert.equal(outRaw, "");
  assert.ok(errRaw.includes("[warn] caution tube"));
});
