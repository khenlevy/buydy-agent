import { marketInPreopenPause } from "../decisions/screenOpenMarketBuys.js";
import { releaseClosedVenueForLiveMarket } from "../research/researchController.js";
import { refreshPromptSessionHeader, symbolExchangeSession } from "../sessions/exchangeSessions.js";
import { resetBootstrapState } from "./bootstrapScreen.js";
import { clearScreenDeliveries } from "./rollWindow.js";
import { openVenues } from "./runState.js";

/** The caller's preset shortlist; a failed read keeps the last preset. */
async function refreshPreopenEntries(run, now) {
  const { opts, market } = run;
  if (typeof opts.prepareOpenMarketShortlist === "function") {
    try {
      const prepared = await opts.prepareOpenMarketShortlist({ now });
      if (Array.isArray(prepared)) market.preopenEntries = prepared;
    } catch {
      /* keep the last preset */
    }
  } else if (typeof opts.readPreopenShortlist === "function" && !market.preopenEntries.length) {
    try {
      const read = opts.readPreopenShortlist();
      if (Array.isArray(read)) market.preopenEntries = read;
    } catch {
      /* ignore */
    }
  }
}

/** Preset entries whose market is in its opening pause. Each pause is announced to the model once. */
async function loadPreopen(run, now) {
  await refreshPreopenEntries(run, now);
  const { market } = run;
  const paused = [];
  const seenInStep = new Set();
  for (const entry of market.preopenEntries) {
    const symbols = (entry?.symbols || []).filter(Boolean);
    if (!symbols.length) continue;
    const opensAt = entry.opensAt instanceof Date ? entry.opensAt : new Date(entry.opensAt || 0);
    if (!marketInPreopenPause({ opensAt }, now)) continue;
    const snappedIso = new Date(
      Math.round(opensAt.getTime() / (5 * 60_000)) * (5 * 60_000)
    ).toISOString();
    const key = `${String(entry.exchange || "").toUpperCase()}:${snappedIso}`;
    if (seenInStep.has(key)) continue;
    seenInStep.add(key);
    paused.push(entry);
    if (market.preopenAnnounced.has(key)) continue;
    market.preopenAnnounced.add(key);
    run.messages.push({
      role: "user",
      content: `PAUSE the wide walk. ${entry.exchange} is at its open. Preset only, no full scan: ${symbols.join(", ")}. Research these names, then resume the continuous wide walk.`,
    });
  }
  return paused;
}

/** A venue that just opened resets the screen, the broker halt, and that venue's buy attempts. */
async function onVenuesOpened(run, newlyOpened, now) {
  const { market, researchStore, pass } = run;
  clearScreenDeliveries(run);
  resetBootstrapState(run);
  market.reportedOpenMarketCheck = false;
  const presetCoversOpen = newlyOpened.every((venue) =>
    market.activePreopen.some((entry) => String(entry.exchange || "").toUpperCase() === venue)
  );
  if (!presetCoversOpen) market.screenCache = { at: 0, rows: null };
  market.brokerHaltedThisPass = false;
  market.brokerHaltUntil = 0;
  for (const sym of [...market.boughtOpenMarkets]) {
    const s = symbolExchangeSession(sym, now);
    if (s.known && newlyOpened.includes(s.exchange)) {
      market.boughtOpenMarkets.delete(sym);
    }
  }
  let released = null;
  if (researchStore) {
    released = await releaseClosedVenueForLiveMarket(researchStore, now).catch(() => null);
    if (released && typeof pass.onCaseClosed === "function") {
      await pass.onCaseClosed(released).catch(() => {
        // Re-seating the board is best effort; the released case is already closed in the store.
      });
    }
  }
  const names = newlyOpened.join(", ");
  const aside = released?.symbol
    ? ` ${released.symbol} was set aside because its market is closed.`
    : "";
  const presetLine = presetCoversOpen
    ? `${names} just opened.${aside} Use the preset only. Do not rescreen that market. The wide walk resumes after this pass.`
    : `${names} just opened.${aside} Call screen_stocks_heatmap now and research the first name on an open market. A closed venue waits. Do not finish a closed-market queue first.`;
  run.messages.push({ role: "user", content: presetLine });
}

/**
 * Once per step: load the opening-pause preset, refresh the prompt clock (run-until-stop),
 * and react to venues that opened since the last step.
 */
export async function syncLiveExchangeClock(run) {
  const now = new Date();
  const { market, messages } = run;
  market.activePreopen = await loadPreopen(run, now);
  if (run.untilStop && messages[0] && typeof messages[0].content === "string") {
    messages[0].content = refreshPromptSessionHeader(messages[0].content, now);
  }
  const currentOpen = openVenues(now);
  const newlyOpened = [...currentOpen].filter((venue) => !market.prevOpenVenues.has(venue));
  market.prevOpenVenues = currentOpen;
  if (newlyOpened.length > 0) await onVenuesOpened(run, newlyOpened, now);
}
