import { AUTH_PRINCIPAL_KEY } from "./contextKeys.js";
import { getContextValue, setContextValue } from "./runContext.js";

/**
 * @typedef {{
 *   sub: string,
 *   email: string,
 *   jti?: string,
 *   role?: 'admin' | 'analyst',
 *   actorSub?: string,
 *   actorEmail?: string,
 *   actorRole?: 'admin' | 'analyst',
 *   rolePreviewActive?: boolean,
 *   billingActive?: boolean,
 * }} AuthPrincipal
 */

/**
 * Store a frozen snapshot of JWT-derived identity. Does not verify tokens.
 * @param {AuthPrincipal | null | undefined} principal
 */
export function setAuthPrincipal(principal) {
  if (principal == null || typeof principal !== "object") {
    return;
  }
  const sub = typeof principal.sub === "string" ? principal.sub : String(principal.sub ?? "");
  const email = typeof principal.email === "string" ? principal.email : "";
  const role =
    principal.role === "admin" || principal.role === "analyst" ? principal.role : undefined;
  const actorRole =
    principal.actorRole === "admin" || principal.actorRole === "analyst"
      ? principal.actorRole
      : undefined;
  const actorSub = typeof principal.actorSub === "string" ? principal.actorSub : undefined;
  const actorEmail = typeof principal.actorEmail === "string" ? principal.actorEmail : undefined;
  /** @type {AuthPrincipal} */
  const snapshot = Object.freeze({
    sub,
    email,
    ...(typeof principal.jti === "string" ? { jti: principal.jti } : {}),
    ...(role ? { role } : {}),
    ...(actorSub ? { actorSub } : {}),
    ...(actorEmail ? { actorEmail } : {}),
    ...(actorRole ? { actorRole } : {}),
    ...(principal.rolePreviewActive === true ? { rolePreviewActive: true } : {}),
    ...(typeof principal.billingActive === "boolean"
      ? { billingActive: principal.billingActive }
      : {}),
  });
  setContextValue(AUTH_PRINCIPAL_KEY, snapshot);
}

/**
 * @returns {Readonly<AuthPrincipal>|null}
 */
export function getAuthPrincipal() {
  const v = getContextValue(AUTH_PRINCIPAL_KEY);
  if (v && typeof v === "object" && "sub" in v && typeof v.sub === "string") {
    return /** @type {Readonly<AuthPrincipal>} */ (v);
  }
  return null;
}

export class NoAuthPrincipalError extends Error {
  constructor(message = "No authenticated principal in request context") {
    super(message);
    this.name = "NoAuthPrincipalError";
    /** @type {string} */
    this.code = "ERR_NO_AUTH_PRINCIPAL";
    /** @type {number} */
    this.statusCode = 500;
  }
}

/**
 * @returns {Readonly<AuthPrincipal>}
 */
export function requireAuthPrincipal() {
  const p = getAuthPrincipal();
  if (!p?.sub) {
    throw new NoAuthPrincipalError();
  }
  return p;
}
