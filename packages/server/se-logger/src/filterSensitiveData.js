import { SENSITIVE_EXACT_KEYS, SENSITIVE_FIELDS } from './sensitiveFields.js';

const MAX_DEPTH = 10;

/**
 * Log/meta field names where long alphanumeric values are expected (camelCase actions, region codes).
 * Avoids false `[POTENTIAL_SECRET]` on e.g. `action: "euronextNoFeedUrlForRegion"`.
 * @type {ReadonlySet<string>}
 */
export const SAFE_LONG_ALPHANUM_VALUE_KEYS = new Set([
  'action',
  'job',
  'tool',
  'cycleid',
  'playbookid',
  'viewid',
  'stopreason',
  'region',
  'source',
  'venueregion',
  'envvar',
  'label',
  'optoutenv',
  'reason',
  'reasons',
  // Metric ids (`NetDebtToEBITDAChange1Y`) and schema fields name a number, never a credential;
  // masked, `metricOutOfSchemaRange` lines could not be traced (1,073 of 3,808, prod 2027-01-02).
  'metric',
  'metricid',
  'metrickey',
  'field',
  'dbfield',
  'failure',
  'plangap',
  'appdir',
  'attempt_id',
  'visitor_id',
  'mixpanel_distinct_id',
  'email_distinct_id',
  'distinct_id',
  'user_id',
  'userid',
  // Stripe object ids (`in_…`, `sub_…`) name an invoice or a subscription; they grant nothing.
  'stripeinvoiceid',
  'stripesubscriptionid',
  'billingref',
]);

/**
 * @param {string} lowerKey
 * @returns {boolean}
 */
export function isSensitiveKey(lowerKey) {
  if (SENSITIVE_FIELDS.some((field) => lowerKey.includes(field))) return true;
  return SENSITIVE_EXACT_KEYS.some(
    (word) =>
      lowerKey === word ||
      lowerKey.endsWith(`_${word}`) ||
      lowerKey.endsWith(`-${word}`),
  );
}

/**
 * A yes/no flag cannot leak a secret (e.g. `password_filled: "false"`), so it
 * stays visible even when its key names a sensitive field.
 * @param {unknown} value
 * @returns {boolean}
 */
function isFlagValue(value) {
  return typeof value === 'boolean' || value === 'true' || value === 'false';
}

/**
 * Recursively filter sensitive data from objects
 * @param {*} obj
 * @param {number} depth
 * @param {string | null} [parentKey] object property name for this value (for string heuristics)
 * @returns {*}
 */
/**
 * True when the logger would print this string value as `[POTENTIAL_SECRET]` under `key`.
 * Shared with the code audit so "will this reason code survive the mask" has one answer.
 * @param {string} key meta property name
 * @param {string} value
 */
export function isMaskedAsPotentialSecret(key, value) {
  if (typeof value !== 'string') return false;
  if (SAFE_LONG_ALPHANUM_VALUE_KEYS.has(String(key).toLowerCase()))
    return false;
  return value.length > 20 && /^[a-zA-Z0-9+/=_-]+$/.test(value);
}

export function filterSensitiveData(obj, depth = 0, parentKey = null) {
  if (depth > MAX_DEPTH) return '[MAX_DEPTH_REACHED]';

  if (obj === null || obj === undefined) return obj;

  if (typeof obj === 'string') {
    return isMaskedAsPotentialSecret(parentKey ?? '', obj)
      ? '[POTENTIAL_SECRET]'
      : obj;
  }

  if (typeof obj !== 'object') return obj;

  if (Array.isArray(obj)) {
    return obj.map((item) => filterSensitiveData(item, depth + 1, parentKey));
  }

  const filtered = {};
  for (const [key, value] of Object.entries(obj)) {
    const isSensitive =
      isSensitiveKey(key.toLowerCase()) && !isFlagValue(value);
    filtered[key] = isSensitive
      ? '[REDACTED]'
      : filterSensitiveData(value, depth + 1, key);
  }

  return filtered;
}
