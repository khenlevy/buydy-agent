import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  loadCustomerEnv,
  parseSimpleDotEnvFile,
} from "../../src/agentEnvFile.js";

test("parseSimpleDotEnvFile reads quoted values and skips comments", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-env-"));
  const file = path.join(dir, ".env");
  fs.writeFileSync(
    file,
    '# comment\nSTOCKS_API_URL="https://api.example.com"\nEMPTY=\n',
  );
  const parsed = parseSimpleDotEnvFile(file);
  assert.equal(parsed.STOCKS_API_URL, "https://api.example.com");
  assert.equal(
    parseSimpleDotEnvFile(path.join(dir, "missing")).STOCKS_API_URL,
    undefined,
  );
});

test("loadCustomerEnv fills missing keys and refuses owner mode", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-home-"));
  fs.writeFileSync(
    path.join(dir, ".env"),
    "STOCKS_API_URL=https://api.example.com\n",
  );
  const env = { BUYDY_AGENT_HOME: dir };
  loadCustomerEnv(env);
  assert.equal(env.AGENT_DEPLOY_MODE, "customer");
  assert.equal(env.AGENT_PROFILE, "live");
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.STOCKS_API_URL, "https://api.example.com");
  assert.throws(
    () =>
      loadCustomerEnv({ BUYDY_AGENT_HOME: dir, AGENT_DEPLOY_MODE: "owner" }),
    /owner/,
  );
});

test("loadCustomerEnv defaults the Buydy API and site when .env leaves them empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "buydy-home-"));
  const env = { BUYDY_AGENT_HOME: dir };
  loadCustomerEnv(env);
  assert.equal(env.STOCKS_API_URL, "https://app.buydy.co");
  assert.equal(env.STOCKS_WEB_URL, "https://app.buydy.co");
});
