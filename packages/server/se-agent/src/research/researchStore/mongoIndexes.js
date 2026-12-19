// Creates the research collections' indexes once per process (one OPEN case and one cursor per user).
import {
  AGENT_RESEARCH_CASES,
  AGENT_RESEARCH_CURSOR,
  AGENT_RESEARCH_DECISIONS,
  AGENT_RESEARCH_EVIDENCE,
} from "./collections.js";

let indexesReady = false;

export async function ensureResearchIndexes(db) {
  if (indexesReady) return;
  await db
    .collection(AGENT_RESEARCH_CASES)
    .createIndex(
      { userId: 1 },
      { unique: true, partialFilterExpression: { status: "OPEN" }, name: "one_open_case" }
    );
  await db
    .collection(AGENT_RESEARCH_EVIDENCE)
    .createIndex({ userId: 1, fingerprint: 1 }, { unique: true, name: "evidence_fingerprint" });
  await db.collection(AGENT_RESEARCH_DECISIONS).createIndex({ userId: 1, createdAt: -1 });
  await db
    .collection(AGENT_RESEARCH_CURSOR)
    .createIndex({ userId: 1 }, { unique: true, name: "one_cursor" });
  indexesReady = true;
}
