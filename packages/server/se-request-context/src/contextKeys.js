/** Symbol keys avoid collisions with arbitrary string keys on the context {@link Map}. */

export const AUTH_PRINCIPAL_KEY = Symbol("buydy.authPrincipal");

/** Reserved for future tracing middleware */
export const REQUEST_ID_KEY = Symbol("buydy.requestId");
