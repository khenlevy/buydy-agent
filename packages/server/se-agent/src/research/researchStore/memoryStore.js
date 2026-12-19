// In-process research store (tests and offline runs) with the same contract as the Mongo store.
import { LOCAL_OWNER_USER_ID } from "../../context/agentExecutionContext.js";
import { emptyOpenCase, isBlockingClose, screenIsFresh } from "../researchCase.js";
import { upperSymbol } from "../../shared/upperSymbol.js";
import {
  emptyCursor,
  finishedCheckpoint,
  openedCheckpoint,
  shownCheckpoint,
} from "./checkpoint.js";
import {
  activeBlockingClose,
  eligibleLater,
  qualifiedCooldownEnd,
  QUALIFIED_COOLDOWN_MS,
} from "./cooldowns.js";
import { pickBestFreshScreen } from "./freshScreen.js";

const isOpenRowOf = (symbol) => (row) => row.symbol === symbol && row.status === "OPEN";

/** Replaces the symbol's OPEN row with `doc`, or appends it. */
function replaceOpenRow(cases, doc) {
  const idx = cases.findIndex(isOpenRowOf(doc.symbol));
  if (idx >= 0) cases[idx] = doc;
  else cases.push(doc);
}

/** Symbol → ISO end of cooldown: QUALIFIED for six hours after close, others until nextEligibleAt. */
function cooldownEntries(cases, now) {
  const map = new Map();
  const qualifiedCutoffMs = now.getTime() - QUALIFIED_COOLDOWN_MS;
  for (const row of cases) {
    if (row.status === "QUALIFIED") {
      const closedMs = row.closedAt ? new Date(row.closedAt).getTime() : 0;
      if (closedMs > qualifiedCutoffMs) map.set(row.symbol, qualifiedCooldownEnd(closedMs));
      continue;
    }
    if (!row.nextEligibleAt) continue;
    if (new Date(row.nextEligibleAt).getTime() <= now.getTime()) continue;
    map.set(row.symbol, row.nextEligibleAt);
  }
  return map;
}

function freshScreens(evidence, now, screenValidAfter) {
  const fresh = [...evidence.values()].filter(
    (row) => row.operation === "screen" && screenIsFresh(row, now, screenValidAfter)
  );
  return fresh.sort((a, b) => String(b.fetchedAt || "").localeCompare(String(a.fetchedAt || "")));
}

/** Case lifecycle methods over an in-memory case list. */
function memoryCaseMethods(state) {
  const { cases } = state;
  return {
    async getOpenCase() {
      return state.open;
    },
    async latestCase(symbol) {
      const key = upperSymbol(symbol);
      return cases.findLast((row) => row.symbol === key) || null;
    },
    async claimSymbol(symbol, now = new Date(), countThisPass = true) {
      const key = upperSymbol(symbol);
      const { open } = state;
      if (open?.status === "OPEN") {
        if (open.symbol === key) return { ok: true, case: open };
        return { ok: false, reason: "another_open", case: open };
      }
      const blocked = cases.findLast(
        (row) =>
          row.symbol === key &&
          isBlockingClose(row.status) &&
          eligibleLater(row.nextEligibleAt, now)
      );
      if (blocked) return { ok: false, reason: "cooldown", case: blocked };
      const prior = cases.findLast((row) => row.symbol === key && row.status === "DEFERRED");
      state.open = emptyOpenCase(LOCAL_OWNER_USER_ID, key, now, prior || null);
      state.open.passCount = countThisPass ? 1 : 0;
      cases.push(state.open);
      return { ok: true, case: state.open };
    },
    async bumpPass() {
      if (!state.open) return null;
      state.open.passCount = (state.open.passCount || 0) + 1;
      return state.open;
    },
    async saveCase(next) {
      if (next?.status === "OPEN") state.open = next;
      const idx = cases.findIndex(
        (row) =>
          row === state.open ||
          (row.startedAt === next.startedAt && row.symbol === next.symbol && row.status === "OPEN")
      );
      if (idx >= 0) cases[idx] = next;
      return next;
    },
    async closeCase(next) {
      replaceOpenRow(cases, next);
      if (state.open?.symbol === next.symbol) state.open = null;
      return next;
    },
    async recordStoredReject(doc) {
      const existing = await this.closedSymbol(doc.symbol);
      if (existing) return existing;
      if (state.open?.symbol === doc.symbol) state.open = null;
      replaceOpenRow(cases, doc);
      return doc;
    },
    async cooldownMap(now = new Date()) {
      return cooldownEntries(cases, now);
    },
    async closedSymbol(symbol, now = new Date()) {
      return activeBlockingClose(await this.latestCase(symbol), now);
    },
  };
}

/** Evidence, decision, cursor and checkpoint methods over in-memory state. */
function memoryPassMethods(state) {
  const { evidence, decisions } = state;
  return {
    async findEvidence(fp) {
      return evidence.get(fp) || null;
    },
    async saveEvidence(fp, doc) {
      evidence.set(fp, doc);
      return doc;
    },
    async latestFreshScreen(now = new Date()) {
      return pickBestFreshScreen(freshScreens(evidence, now, state.cursor.screenValidAfter), now);
    },
    async appendDecision(doc) {
      decisions.push(doc);
      return doc;
    },
    async listDecisions() {
      return decisions;
    },
    async getCursor() {
      return state.cursor;
    },
    async setCursor(patch) {
      state.cursor = { ...state.cursor, ...patch, checkpoint: state.cursor.checkpoint };
      return state.cursor;
    },
    async getCheckpoint() {
      return state.cursor.checkpoint;
    },
    async openCheckpoint({ passId, symbol }) {
      if (state.cursor.checkpoint?.status === "open") return state.cursor.checkpoint;
      state.cursor.checkpoint = openedCheckpoint({ passId, symbol });
      return state.cursor.checkpoint;
    },
    async noteShown(progress) {
      state.cursor.checkpoint = shownCheckpoint(state.cursor.checkpoint, progress);
      return state.cursor.checkpoint;
    },
    async finishCheckpoint() {
      state.cursor.checkpoint = finishedCheckpoint(state.cursor.checkpoint);
      return state.cursor.checkpoint;
    },
  };
}

export function createMemoryResearchStore() {
  const state = {
    cases: [],
    evidence: new Map(),
    decisions: [],
    open: null,
    cursor: emptyCursor(),
  };
  return { ...memoryCaseMethods(state), ...memoryPassMethods(state) };
}
