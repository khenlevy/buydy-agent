import crypto from "node:crypto";

/**
 * Bybit V5 HMAC signature (headers auth).
 *
 * @param {string} secret
 * @param {string} payload timestamp + apiKey + recvWindow + queryOrBody
 */
export function signBybitV5(secret, payload) {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}
