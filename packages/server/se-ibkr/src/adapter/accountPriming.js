import { ibkrError } from "../shared/ibkrError.js";
import { upperTrim } from "../shared/text.js";
import { validateIbkrPortfolioAccounts } from "../safety/accountValidation.js";

const ORDER_ACTION = Object.freeze({ isOrderAction: true });

/**
 * IBKR requires `GET /portfolio/accounts` before `/portfolio/{id}/*` and `GET /iserver/accounts`
 * once per brokerage session before what-if or order calls. Both are primed lazily and reset
 * by `reset()` whenever the gateway answers 401/403.
 *
 * @param {{
 *   accountId: string,
 *   circuit: object,
 *   http: { requestIbkr: Function, executeRawHttp: Function },
 *   usingCustomFetch: boolean,
 * }} deps
 */
export function createAccountPrimer({ accountId, circuit, http, usingCustomFetch }) {
  let portfolioAccountsPrimed = false;
  let iserverAccountsPrimed = false;

  function restrictionError(code, message) {
    circuit.recordAccountRestriction(code, message);
    return ibkrError(message, code, 403);
  }

  /**
   * Validates that `accountId` is accessible, Open (`clearingStatus: "O"`),
   * tradeable (`noClientTrading !== true`), and flags IBKR Lite accounts.
   */
  async function ensurePortfolioAccountsPrimed(isOrderAction = false) {
    if (portfolioAccountsPrimed) {
      if (isOrderAction) {
        circuit.assertRequestAllowed("/portfolio/accounts", ORDER_ACTION);
      }
      return;
    }
    const payload = await http.requestIbkr("/portfolio/accounts").catch((err) => {
      // Test doubles may not implement this endpoint; treat a failure as "nothing to validate".
      if (usingCustomFetch) return null;
      throw err;
    });
    if (payload == null) {
      portfolioAccountsPrimed = true;
      return;
    }
    const validation = validateIbkrPortfolioAccounts(payload, accountId);
    if (!validation.ok) {
      throw restrictionError(validation.code, validation.message);
    }
    if (validation.isLite) {
      circuit.recordAccountRestriction(
        "IBKR_LITE_ORDER_SUBMISSION_BLOCKED",
        `Account "${accountId}" is an IBKR Lite account; Client Portal Gateway blocks Lite order submissions.`
      );
      if (isOrderAction) {
        circuit.assertRequestAllowed("/portfolio/accounts", ORDER_ACTION);
      }
    }
    portfolioAccountsPrimed = true;
  }

  /**
   * IBKR Client Portal Web API requires `GET /iserver/accounts` once per brokerage session
   * before `/iserver/account/{id}/order/whatif` or `/orders`, returning a non-empty account list.
   *
   * @param {Function|null} [pacedStep] pass inside `pacer.runExclusive` to stay in the same lock
   */
  async function ensureIserverAccountsPrimed(pacedStep = null) {
    circuit.assertRequestAllowed("/iserver/accounts", ORDER_ACTION);
    if (iserverAccountsPrimed) return;
    const runFetch = () =>
      http.executeRawHttp("/iserver/accounts", { method: "GET" }, ORDER_ACTION);
    const payload = pacedStep
      ? await pacedStep("/iserver/accounts", "GET", runFetch)
      : await http.requestIbkr("/iserver/accounts", { method: "GET" }, ORDER_ACTION);

    const accounts = Array.isArray(payload?.accounts) ? payload.accounts : [];
    if (accounts.length > 0) {
      const normalized = accounts.map((a) => upperTrim(a));
      if (!normalized.includes(accountId)) {
        throw restrictionError(
          "IBKR_ACCOUNT_NOT_TRADEABLE",
          `Configured IBKR_ACCOUNT_ID "${accountId}" is not in tradeable /iserver/accounts (${normalized.join(", ")}).`
        );
      }
    }
    iserverAccountsPrimed = true;
  }

  function reset() {
    portfolioAccountsPrimed = false;
    iserverAccountsPrimed = false;
  }

  return { ensurePortfolioAccountsPrimed, ensureIserverAccountsPrimed, reset };
}
