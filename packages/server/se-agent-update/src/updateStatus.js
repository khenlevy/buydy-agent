import fs from "node:fs";
import path from "node:path";
import { customerUpdateStatusPath } from "@buydy/se-agent-profile";

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    // A missing status file means the launcher has not written an update state yet.
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`);
  return value;
}

export function readUpdateStatus(env = process.env) {
  return readJson(customerUpdateStatusPath(env), { state: "idle", message: "" });
}

export function writeUpdateStatus(status, env = process.env) {
  return writeJson(customerUpdateStatusPath(env), {
    state: status.state || "idle",
    message: status.message || "",
    sha: status.sha || null,
    updatedAt: new Date().toISOString(),
  });
}
