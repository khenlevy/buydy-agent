import { keepBestOpportunities } from "@buydy/se-agent";
import { slateSeats } from "./cycle/cycleState.js";
import { accountFigures } from "./accountSource.js";
import { readBook, readPicks, writeBook } from "./picksFile.js";
import { recordSlate } from "./researchSlate.js";
import {
  acceptLiveBook,
  bookWithOccupied,
  mapBrokerBook,
  occupiedSymbols,
  storedPositionCount,
} from "./traderBook.js";
import { advanceStoredTransactions } from "./transactionsFile.js";

/**
 * Re-read the broker after a fill. An empty read with no equity keeps the saved book.
 * A changed slate is saved through `recordSlate`.
 *
 * @param {{
 *   broker: object,
 *   log?: { business?: Function },
 *   dir?: string,
 * }} deps
 */
export async function syncLiveBook(deps) {
  const broker = deps.broker;
  if (typeof broker?.getPositions !== "function") return { accepted: false, positions: [] };
  try {
    let ordersOk = false;
    let ordersError = null;
    let openOrders = [];
    if (typeof broker.listOpenOrders === "function") {
      try {
        openOrders = await broker.listOpenOrders();
        ordersOk = true;
      } catch (error) {
        ordersError = error;
        deps.log?.business?.("[app-agent-cron] book-orders-keep", {
          action: "bookOrdersReadFailed",
          reason: "open_orders_unreadable",
          error: error?.message || String(error),
        });
      }
    }
    const [positions, summary] = await Promise.all([
      broker.getPositions(),
      typeof broker.getAccountSummary === "function"
        ? broker.getAccountSummary().catch(() => null)
        : Promise.resolve(null),
    ]);
    const current = readBook(deps.dir);
    if (
      !acceptLiveBook({
        positions,
        equityUsd: summary?.netLiquidationUsd,
        storedPositionCount: storedPositionCount(current.positions),
      })
    ) {
      deps.log?.business?.("[app-agent-cron] book-keep", {
        reason: "empty_live_read",
      });
      return { accepted: false, positions: current.positions };
    }
    // An unreadable order list is not an empty one: the saved working orders stay.
    const mapped = mapBrokerBook(positions, ordersError ? current.orders : openOrders);
    try {
      advanceStoredTransactions({
        openOrders: Array.isArray(openOrders) ? openOrders : [],
        positions: mapped.positions,
        trusted: ordersOk,
        dir: deps.dir,
      });
    } catch {
      /* blotter advance is best-effort */
    }
    const occupied = occupiedSymbols(mapped.heldSymbols, mapped.workingSymbols);
    const picks = readPicks(deps.dir);
    const active = picks.opportunities || [];
    const cleaned =
      active.length && occupied.size > 0
        ? keepBestOpportunities(active, [], new Date().toISOString(), {
            heldSymbols: occupied,
            seats: slateSeats(),
          })
        : { opportunities: active, dropped: [] };
    const changed = cleaned.opportunities.length !== active.length;
    if (changed) {
      const recorded = recordSlate({
        dir: deps.dir,
        slate: cleaned,
        occupied: [...occupied],
        allowEmpty: true,
        positions: mapped.positions,
        orders: mapped.orders,
      });
      return {
        accepted: true,
        positions,
        heldSymbols: mapped.heldSymbols,
        workingSymbols: mapped.workingSymbols,
        bookPositions: mapped.positions,
        openOrders: Array.isArray(openOrders) ? openOrders : [],
        picks: recorded.picks,
      };
    }
    writeBook(
      bookWithOccupied(current, {
        positions: mapped.positions,
        orders: mapped.orders,
        candidates: active.map((row) => ({
          symbol: String(row.symbol || "").toUpperCase(),
          score: Number(row.score) || 0,
        })),
        occupied,
        limit: 3,
        account: accountFigures(summary),
      }),
      deps.dir
    );
    return {
      accepted: true,
      positions,
      heldSymbols: mapped.heldSymbols,
      workingSymbols: mapped.workingSymbols,
      bookPositions: mapped.positions,
      openOrders: Array.isArray(openOrders) ? openOrders : [],
      picks: null,
    };
  } catch (err) {
    deps.log?.business?.("[app-agent-cron] book-write-warn", {
      error: err?.message || String(err),
    });
    return { accepted: false, positions: [] };
  }
}
