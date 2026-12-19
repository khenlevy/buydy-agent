import { accountFigures } from "../accountSource.js";
import { readBook, writeBook } from "../picksFile.js";
import {
  acceptLiveBook,
  bookWithOccupied,
  mapBrokerBook,
  occupiedSymbols,
  storedPositionCount,
} from "../traderBook.js";
import { advanceStoredTransactions } from "../transactionsFile.js";

/** Working orders, and whether the broker read succeeded (an untrusted list does not advance the blotter). */
async function readLiveOrders(broker) {
  if (typeof broker.listOpenOrders !== "function") return { liveOrders: [], ordersOk: false };
  try {
    return { liveOrders: await broker.listOpenOrders(), ordersOk: true };
  } catch {
    return { liveOrders: [], ordersOk: false };
  }
}

function readLiveAccount(broker) {
  return Promise.all([
    broker.getPositions(),
    typeof broker.getAccountSummary === "function"
      ? broker.getAccountSummary().catch(() => null)
      : Promise.resolve(null),
  ]);
}

function advanceBlotter(input) {
  try {
    advanceStoredTransactions(input);
  } catch {
    /* blotter advance is best-effort */
  }
}

/**
 * Read the live broker book into `state` and book.json when the session can trade.
 * A book the broker returns empty while the stored one is not is refused (`acceptLiveBook`).
 * Any read failure leaves `state` at what it already holds; memory fills in later.
 *
 * @param {object} state cycle state (mutated)
 * @param {{ broker: object, canTrade: boolean }} input
 */
export async function loadLiveBook(state, { broker, canTrade }) {
  if (!canTrade || typeof broker?.getPositions !== "function") return;
  try {
    const { liveOrders, ordersOk } = await readLiveOrders(broker);
    const [livePositions, liveSummary] = await readLiveAccount(broker);
    state.liveAccountSummary = liveSummary;
    const currentBook = readBook();
    const accepted = acceptLiveBook({
      positions: livePositions,
      equityUsd: liveSummary?.netLiquidationUsd,
      storedPositionCount: storedPositionCount(currentBook.positions),
    });
    if (!accepted) return;
    state.livePositionsLoaded = true;
    const mapped = mapBrokerBook(livePositions, liveOrders);
    state.initialHeldPositions = mapped.positions;
    state.initialOpenOrders = Array.isArray(liveOrders) ? liveOrders : [];
    state.workingSymbolList = mapped.workingSymbols;
    writeBook(
      bookWithOccupied(currentBook, {
        positions: mapped.positions,
        orders: mapped.orders,
        occupied: occupiedSymbols(mapped.heldSymbols, mapped.workingSymbols),
        account: accountFigures(liveSummary),
      })
    );
    advanceBlotter({
      openOrders: state.initialOpenOrders,
      positions: mapped.positions,
      trusted: ordersOk,
    });
  } catch {
    /* fall back to memory positions below */
  }
}
