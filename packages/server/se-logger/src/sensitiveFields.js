/**
 * Case-insensitive substrings; values for matching keys are replaced with [REDACTED].
 * Keep in sync with tests in tests/unit/logger.test.js (e.g. id vs sessionid).
 */
export const SENSITIVE_FIELDS = [
  "password",
  "passwd",
  "pwd",
  "secret",
  "secrets",
  "token",
  "tokens",
  "auth_token",
  "access_token",
  "refresh_token",
  "key",
  "api_key",
  "private_key",
  "public_key",
  "credential",
  "credentials",
  "session",
  "sessions",
  "sessionid",
  "cookie",
  "cookies",
  "authorization",
  "bearer",
  "jwt",
  "mongo_password",
  "mongodb_password",
  "db_password",
  "database_password",
  "ssh_password",
  "ssh_key",
  "aws_secret",
  "aws_key",
  "github_token",
  "git_token",
  "slack_token",
  "discord_token",
  "stripe_key",
  "stripe_secret",
  "paypal_key",
  "paypal_secret",
  "email_password",
  "smtp_password",
  "redis_password",
  "redis_key",
  "encryption_key",
  "decryption_key",
  "signing_key",
  "verification_key",
];

/**
 * Short words that are secrets only as a whole key (or a `-`/`_` segment of
 * one at the end, e.g. `x-auth`). As substrings they would hide shared
 * analytics keys such as `auth_stage` or `auth_method`.
 */
export const SENSITIVE_EXACT_KEYS = ["auth"];
