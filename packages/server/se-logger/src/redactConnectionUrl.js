/** Redact user:password in common URL forms (mongodb://, https://, …). */
export function redactConnectionUrl(url) {
  return url.replace(/(:\/\/[^:]+:)[^@]+(@)/, "$1[REDACTED]$2");
}
