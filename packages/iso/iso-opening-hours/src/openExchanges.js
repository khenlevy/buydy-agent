import { STOCK_EXCHANGE_SESSION_DEFS } from './catalog/stockExchangeSessions.js';
import { resolveSession } from './resolveSession.js';
import { getSessionStatus, minutesUntilSessionClose } from './sessionClock.js';

/**
 * Open exchanges, soonest close first. Closed venues are omitted.
 *
 * @param {Date} [at]
 * @returns {Array<{ exchange: string, exchangeCode: string, minutesUntilClose: number }>}
 */
export function openExchangesByClose(at = new Date()) {
  /** @type {Map<string, { suffix: string, def: object }>} */
  const byCode = new Map();
  for (const [suffix, def] of Object.entries(STOCK_EXCHANGE_SESSION_DEFS)) {
    const code = String(def?.exchangeCode || suffix).toUpperCase();
    const existing = byCode.get(code);
    if (!existing || suffix === code) byCode.set(code, { suffix, def });
  }

  const open = [];
  for (const { suffix, def } of byCode.values()) {
    const session = resolveSession({
      timezone: def.timezone,
      exchangeCode: def.exchangeCode ?? suffix,
      session: def,
    });
    if (!getSessionStatus(session, at).isOpen) continue;
    const minutesUntilClose = minutesUntilSessionClose(session, at);
    if (minutesUntilClose == null) continue;
    open.push({
      exchange: suffix,
      exchangeCode: String(def.exchangeCode || suffix).toUpperCase(),
      minutesUntilClose,
    });
  }
  open.sort(
    (a, b) =>
      a.minutesUntilClose - b.minutesUntilClose ||
      a.exchange.localeCompare(b.exchange),
  );
  return open;
}
