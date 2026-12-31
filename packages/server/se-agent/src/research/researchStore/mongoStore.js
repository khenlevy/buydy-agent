import { LOCAL_OWNER_USER_ID } from "../../context/agentExecutionContext.js";
// Mongo-backed research store: one OPEN case, evidence, decisions and the pass cursor per user.
import { getAgentStateDb } from "../../store/agentStateDb.js";
import { httpAgentState } from "../../store/agentStateBackend.js";
import { readMarketShadowComposites, withShadowComposite } from "../../shadow/compositeShadow.js";
import { emptyOpenCase, screenIsFresh } from "../researchCase.js";
import { upperSymbol } from "../../shared/upperSymbol.js";
import {
  AGENT_RESEARCH_CASES,
  AGENT_RESEARCH_CURSOR,
  AGENT_RESEARCH_DECISIONS,
  AGENT_RESEARCH_EVIDENCE,
} from "./collections.js";
import {
  emptyCheckpoint,
  emptyCursor,
  finishedCheckpoint,
  openedCheckpoint,
  shownCheckpoint,
} from "./checkpoint.js";
import { activeBlockingClose } from "./cooldowns.js";
import { claimCooldownFilter, cooldownMapFilter, cooldownMapFromRows } from "./mongoCooldowns.js";
import { ensureResearchIndexes } from "./mongoIndexes.js";
import { mongoStoredRejectMethods } from "./mongoStoredRejects.js";
import { pickBestFreshScreen } from "./freshScreen.js";

/**
 * Fields a caller may write. The row's id never changes, and its owner is the store's user, so a
 * document an agent sends back can neither break the update nor land on another user.
 */
function ownFields(doc, userId) {
  const { _id, ...rest } = doc || {};
  return { ...rest, userId };
}

/** Inserts the new OPEN case; a lost unique-index race answers with whichever case is open. */
async function insertOpenCase(col, userId, doc) {
  try {
    await col.insertOne(doc);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const existing = await col.findOne({ userId, status: "OPEN" });
    return { ok: Boolean(existing), reason: "another_open", case: existing };
  }
  return { ok: true, case: doc };
}

/** Case lifecycle methods on `agent_research_cases`. */
function mongoCaseMethods(userId, db) {
  const cases = async () => (await db()).collection(AGENT_RESEARCH_CASES);
  return {
    async getOpenCase() {
      return (await cases()).findOne({ userId, status: "OPEN" });
    },
    async latestCase(symbol) {
      return (await cases())
        .find({ userId, symbol: upperSymbol(symbol) })
        .sort({ startedAt: -1 })
        .limit(1)
        .next();
    },
    async claimSymbol(symbol, now = new Date(), countThisPass = true) {
      const key = upperSymbol(symbol);
      const col = await cases();
      const open = await col.findOne({ userId, status: "OPEN" });
      if (open) {
        if (open.symbol === key) return { ok: true, case: open };
        return { ok: false, reason: "another_open", case: open };
      }
      const blocked = await col.findOne(claimCooldownFilter(userId, key, now));
      if (blocked) return { ok: false, reason: "cooldown", case: blocked };
      const prior = await col
        .find({ userId, symbol: key, status: "DEFERRED" })
        .sort({ closedAt: -1 })
        .limit(1)
        .next();
      const doc = emptyOpenCase(userId, key, now, prior || null);
      doc.passCount = countThisPass ? 1 : 0;
      return insertOpenCase(col, userId, doc);
    },
    async bumpPass() {
      return (await cases()).findOneAndUpdate(
        { userId, status: "OPEN" },
        { $inc: { passCount: 1 } },
        { returnDocument: "after" }
      );
    },
    async saveCase(next) {
      await (
        await cases()
      ).updateOne(
        { userId, symbol: next.symbol, status: "OPEN" },
        { $set: ownFields(next, userId) }
      );
      return next;
    },
    async closeCase(next) {
      await (
        await cases()
      ).updateOne(
        { userId, symbol: next.symbol, status: "OPEN" },
        { $set: ownFields(next, userId) }
      );
      return next;
    },
    async cooldownMap(now = new Date()) {
      const rows = await (await cases()).find(cooldownMapFilter(userId, now)).toArray();
      return cooldownMapFromRows(rows);
    },
    async closedSymbol(symbol, now = new Date()) {
      return activeBlockingClose(await this.latestCase(symbol), now);
    },
  };
}

/** Evidence and decision methods. */
function mongoEvidenceMethods(userId, db) {
  return {
    async findEvidence(fp) {
      const database = await db();
      return database.collection(AGENT_RESEARCH_EVIDENCE).findOne({ userId, fingerprint: fp });
    },
    async saveEvidence(fp, doc) {
      const database = await db();
      const stored = { ...ownFields(doc, userId), fingerprint: fp };
      await database
        .collection(AGENT_RESEARCH_EVIDENCE)
        .updateOne({ userId, fingerprint: fp }, { $set: stored }, { upsert: true });
      return stored;
    },
    async latestFreshScreen(now = new Date()) {
      const database = await db();
      const cursor = await this.getCursor();
      const rows = await database
        .collection(AGENT_RESEARCH_EVIDENCE)
        .find({ userId, operation: "screen" })
        .sort({ fetchedAt: -1 })
        .limit(10)
        .toArray();
      const fresh = rows.filter((row) => screenIsFresh(row, now, cursor?.screenValidAfter));
      return pickBestFreshScreen(fresh, now);
    },
    async appendDecision(doc) {
      const database = await db();
      // Shadow only: the latest snapshot composite, recorded beside the decision.
      const [shadowed] = withShadowComposite(
        [doc],
        await readMarketShadowComposites([doc?.symbol])
      );
      const stored = { ...shadowed, userId };
      await database.collection(AGENT_RESEARCH_DECISIONS).insertOne(stored);
      return stored;
    },
    async listDecisions() {
      const database = await db();
      return database
        .collection(AGENT_RESEARCH_DECISIONS)
        .find({ userId })
        .sort({ createdAt: 1 })
        .toArray();
    },
  };
}

/** Pass cursor and checkpoint methods on `agent_research_cursor`. */
function mongoCursorMethods(userId, db) {
  const cursors = async () => (await db()).collection(AGENT_RESEARCH_CURSOR);
  return {
    async getCursor() {
      return (await (await cursors()).findOne({ userId })) || { ...emptyCursor(), userId };
    },
    async setCursor(patch) {
      const col = await cursors();
      const current = await this.getCursor();
      const next = {
        ...current,
        ...patch,
        userId,
        checkpoint: current.checkpoint || emptyCheckpoint(),
      };
      delete next._id;
      await col.updateOne({ userId }, { $set: next }, { upsert: true });
      return next;
    },
    async getCheckpoint() {
      const cursor = await this.getCursor();
      return cursor.checkpoint || emptyCheckpoint();
    },
    async openCheckpoint({ passId, symbol }) {
      const current = await this.getCheckpoint();
      if (current.status === "open") return current;
      return this.saveCheckpoint(openedCheckpoint({ passId, symbol }));
    },
    async saveCheckpoint(checkpoint) {
      await (
        await cursors()
      ).updateOne({ userId }, { $set: { userId, checkpoint } }, { upsert: true });
      return checkpoint;
    },
    async noteShown(progress) {
      return this.saveCheckpoint(shownCheckpoint(await this.getCheckpoint(), progress));
    },
    async finishCheckpoint() {
      return this.saveCheckpoint(finishedCheckpoint(await this.getCheckpoint()));
    },
  };
}

export function createMongoResearchStore(options = {}) {
  const http = !options.getDb && httpAgentState();
  if (http) return http.createResearchStore(options);
  const userId = options.userId || LOCAL_OWNER_USER_ID;
  const getDb = options.getDb || getAgentStateDb;

  async function db() {
    const database = await getDb();
    await ensureResearchIndexes(database);
    return database;
  }

  return {
    ...mongoCaseMethods(userId, db),
    ...mongoStoredRejectMethods(userId, db),
    ...mongoEvidenceMethods(userId, db),
    ...mongoCursorMethods(userId, db),
  };
}
