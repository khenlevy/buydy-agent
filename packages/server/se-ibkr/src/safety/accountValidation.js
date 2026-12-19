import { upperTrim } from "../shared/text.js";

function accountListOf(accountsPayload) {
  if (Array.isArray(accountsPayload)) return accountsPayload;
  if (Array.isArray(accountsPayload?.accounts)) return accountsPayload.accounts;
  return [];
}

function accountIdOf(item) {
  if (typeof item === "string") return item.trim().toUpperCase();
  return upperTrim(item?.accountId || item?.id);
}

/** `noClientTrading`, non-Open clearing status, or an IBKR Lite account. */
function checkAccountObject(matched, normalizedId) {
  if (matched.noClientTrading === true) {
    return {
      ok: false,
      code: "IBKR_CLIENT_TRADING_RESTRICTED",
      message: `IBKR reports noClientTrading=true on account "${normalizedId}". Refusing all order submissions.`,
    };
  }
  const clearing = matched.clearingStatus
    ? String(matched.clearingStatus).trim().toUpperCase()
    : "O";
  if (clearing && clearing !== "O") {
    return {
      ok: false,
      code: "IBKR_ACCOUNT_NOT_OPEN",
      message: `IBKR account "${normalizedId}" clearingStatus is "${clearing}" (expected "O" Open).`,
    };
  }
  const typeText = `${matched.type || ""} ${matched.tradingType || ""} ${matched.businessType || ""} ${matched.desc || ""}`;
  const isLite = /\bLITE\b/i.test(typeText);
  return { ok: true, account: matched, isLite };
}

/**
 * Validates IBKR `/portfolio/accounts` payload against our configured `accountId`
 * and checks `clearingStatus`, `noClientTrading`, and IBKR Lite restrictions.
 *
 * @param {unknown} accountsPayload
 * @param {string} accountId
 * @returns {{ ok: boolean, code?: string, message?: string, isLite?: boolean, account?: object|null }}
 */
export function validateIbkrPortfolioAccounts(accountsPayload, accountId) {
  const list = accountListOf(accountsPayload);
  if (list.length === 0) {
    return { ok: true, account: null, isLite: false };
  }

  const normalizedId = upperTrim(accountId);
  const matched = list.find((item) => accountIdOf(item) === normalizedId);

  if (!matched) {
    return {
      ok: false,
      code: "IBKR_ACCOUNT_NOT_IN_SESSION",
      message: `Configured IBKR_ACCOUNT_ID "${normalizedId}" is not present in the logged-in gateway session accounts.`,
    };
  }

  if (typeof matched === "object" && matched !== null) {
    return checkAccountObject(matched, normalizedId);
  }

  return { ok: true, account: null, isLite: false };
}
