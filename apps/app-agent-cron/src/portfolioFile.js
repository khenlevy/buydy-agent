import path from "node:path";
import logger from "@buydy/se-logger";
import { agentTraderLogDir, readJsonRecovered, writeJsonAtomic } from "@buydy/se-agent";
import { bookSource } from "./accountSource.js";
import { readBook } from "./picksFile.js";

/**
 * What the portfolio page shows beyond the book: IBKR's daily performance, each holding's day
 * change and dividends. Display only. No order, size or halt reads this file.
 */
const FILE_NAME = "portfolio.json";
/** IBKR allows one performance call per 15 minutes; a second one is a 429 that stops trading. */
const PERFORMANCE_EVERY_MS = 60 * 60 * 1000;
const HOLDINGS_EVERY_MS = 5 * 60 * 1000;
const DIVIDENDS_EVERY_MS = 24 * 60 * 60 * 1000;
const DIVIDEND_BATCH = 5;

function emptyPortfolio(accountId = null) {
  return { accountId, performance: null, holdings: null, dividends: null };
}

/** @param {string} [dir] */
export function readPortfolio(dir) {
  try {
    const parsed = readJsonRecovered(path.join(dir || agentTraderLogDir(), FILE_NAME));
    return parsed ? { ...emptyPortfolio(), ...parsed } : emptyPortfolio();
  } catch {
    return emptyPortfolio();
  }
}

/**
 * Join a new series onto the stored one. IBKR sends at most a year, counted from its own first
 * day, so days older than that are kept and the new growth is scaled where the two meet.
 *
 * @param {Array<{ date: string, nav: number|null, growth: number }>} stored
 * @param {Array<{ date: string, nav: number|null, growth: number }>} fresh
 */
export function joinPerformance(stored, fresh) {
  const older = (stored || []).filter((row) => row.date < fresh[0].date);
  if (!older.length) return fresh;
  const meet = stored.find((row) => row.date === fresh[0].date);
  if (!meet) return fresh;
  const scale = meet.growth / fresh[0].growth;
  return [...older, ...fresh.map((row) => ({ ...row, growth: row.growth * scale }))];
}

/**
 * The page joins these figures to the book by symbol. A broker read made before the trader has
 * learned a contract's Buydy symbol names it by its bare ticker (`TKA1`, not `TKA1.VI`), so each
 * position takes the book's symbol: same conid first, else the one book symbol with that ticker.
 *
 * @param {object[]} positions
 * @param {object[]} bookPositions
 */
export function withBookSymbols(positions, bookPositions) {
  const byConid = new Map();
  const byTicker = new Map();
  for (const row of bookPositions || []) {
    const symbol = String(row?.symbol || "").toUpperCase();
    if (!symbol) continue;
    if (Number(row.conid) > 0) byConid.set(Number(row.conid), symbol);
    const ticker = symbol.includes(".") ? symbol.slice(0, symbol.lastIndexOf(".")) : symbol;
    byTicker.set(ticker, byTicker.has(ticker) ? null : symbol);
  }
  return (positions || []).map((row) => {
    const symbol = String(row?.symbol || "").toUpperCase();
    const known =
      byConid.get(Number(row?.conid)) || (symbol.includes(".") ? null : byTicker.get(symbol));
    return known && known !== symbol ? { ...row, symbol: known, buydySymbol: known } : row;
  });
}

function due(block, everyMs, now) {
  const last = new Date(block?.attemptedAt || 0).getTime();
  return !(now.getTime() - last < everyMs);
}

/** Day of the last dividend that already went ex, from Buydy's stored dividend history. */
export function lastExDividend(history, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const days = (Array.isArray(history) ? history : [])
    .map((row) => String(row?.date || "").slice(0, 10))
    .filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && day <= today)
    .sort();
  return days.pop() || null;
}

async function readDividends(dataProvider, symbols, stored, now) {
  const bySymbol = {};
  for (let index = 0; index < symbols.length; index += DIVIDEND_BATCH) {
    const batch = symbols.slice(index, index + DIVIDEND_BATCH);
    const { companies } = await dataProvider.getCompanyDeepDive({
      symbols: batch,
      sections: ["dividends"],
    });
    batch.forEach((symbol, at) => {
      const company = companies?.[at];
      bySymbol[symbol] =
        !company || company.error
          ? stored?.[symbol] || null
          : { lastExDate: lastExDividend(company.dividends?.history, now) };
    });
  }
  return bySymbol;
}

/**
 * Refresh the parts that are due. Best-effort: a failed part keeps its last good figures and
 * says why in the log. The attempt is saved before the call, so a restart cannot repeat it.
 *
 * @param {{ broker: object, dataProvider?: object, dir?: string, now?: Date }} input
 */
export async function refreshPortfolio({ broker, dataProvider, dir, now = new Date() }) {
  const { accountId } = bookSource();
  const file = path.join(dir || agentTraderLogDir(), FILE_NAME);
  const stored = readPortfolio(dir);
  const next = stored.accountId === accountId ? stored : emptyPortfolio(accountId);
  const at = now.toISOString();

  async function part(name, everyMs, read) {
    if (!due(next[name], everyMs, now)) return;
    next[name] = { ...next[name], attemptedAt: at };
    writeJsonAtomic(file, next);
    try {
      const fresh = await read(next[name]);
      if (!fresh) {
        logger.warn("portfolio page figures not refreshed", {
          action: "portfolioRefreshSkipped",
          reason: "unreadable_answer",
          part: name,
        });
        return;
      }
      next[name] = { ...next[name], ...fresh, updatedAt: at };
      writeJsonAtomic(file, next);
    } catch (error) {
      logger.warn("portfolio page figures not refreshed", {
        action: "portfolioRefreshFailed",
        reason: "read_failed",
        part: name,
        code: error?.code || null,
        error: error?.message || String(error),
      });
    }
  }

  if (typeof broker?.getPerformanceHistory === "function") {
    await part("performance", PERFORMANCE_EVERY_MS, async (block) => {
      const points = await broker.getPerformanceHistory();
      return points ? { points: joinPerformance(block.points, points) } : null;
    });
  }
  if (typeof broker?.getAccountTotals === "function") {
    // The account's own totals (value, day P&L, unrealized, realized, cash), as IBKR shows them.
    await part("account", HOLDINGS_EVERY_MS, () => broker.getAccountTotals());
  }
  if (typeof broker?.getHoldingReadings !== "function") return next;
  let positions = [];
  await part("holdings", HOLDINGS_EVERY_MS, async () => {
    positions = withBookSymbols(await broker.getPositions(), readBook(dir).positions);
    return { bySymbol: await broker.getHoldingReadings(positions) };
  });
  const symbols = positions
    .filter((row) => row.quantity > 0 && row.symbol)
    .map((row) => row.symbol);
  const isNew = symbols.some((symbol) => !(symbol in (next.dividends?.bySymbol || {})));
  if (symbols.length && typeof dataProvider?.getCompanyDeepDive === "function") {
    await part("dividends", isNew ? HOLDINGS_EVERY_MS : DIVIDENDS_EVERY_MS, async (block) => ({
      bySymbol: await readDividends(dataProvider, symbols, block.bySymbol, now),
    }));
  }
  return next;
}
