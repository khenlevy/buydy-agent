// Mongo writes for stored rejects: closed cases recorded without a research pass, singly or in bulk.
import { AGENT_RESEARCH_CASES, AGENT_RESEARCH_DECISIONS } from "./collections.js";
import { readShadowComposites, withShadowComposite } from "../../shadow/compositeShadow.js";

/** Unordered bulk insert; per-document failures (e.g. duplicates) are ignored as before. */
function insertManyQuietly(database, name, docs, userId) {
  return database
    .collection(name)
    .insertMany(
      docs.map((doc) => ({ ...doc, userId })),
      { ordered: false }
    )
    .catch(() => {});
}

/** `this` is the whole store: `recordStoredReject` reads `closedSymbol` first. */
export function mongoStoredRejectMethods(userId, db) {
  return {
    async recordStoredReject(doc) {
      const existing = await this.closedSymbol(doc.symbol);
      if (existing) return existing;
      const col = (await db()).collection(AGENT_RESEARCH_CASES);
      const updated = await col.updateOne(
        { userId, symbol: doc.symbol, status: "OPEN" },
        { $set: { ...doc, userId, status: doc.status } }
      );
      if (updated.matchedCount === 0) await col.insertOne({ ...doc, userId });
      return doc;
    },
    async bulkRecordStoredRejects(closedDocs = [], decisionDocs = []) {
      if (!closedDocs.length && !decisionDocs.length) return;
      const database = await db();
      if (closedDocs.length) {
        const symbols = closedDocs.map((doc) => doc.symbol).filter(Boolean);
        if (symbols.length) {
          await database
            .collection(AGENT_RESEARCH_CASES)
            .deleteMany({ userId, symbol: { $in: symbols }, status: "OPEN" });
        }
        await insertManyQuietly(database, AGENT_RESEARCH_CASES, closedDocs, userId);
      }
      if (decisionDocs.length) {
        // Shadow only: the latest snapshot composite, recorded beside each decision.
        const composites = await readShadowComposites(
          database,
          decisionDocs.map((doc) => doc?.symbol)
        );
        const shadowed = withShadowComposite(decisionDocs, composites);
        await insertManyQuietly(database, AGENT_RESEARCH_DECISIONS, shadowed, userId);
      }
    },
  };
}
