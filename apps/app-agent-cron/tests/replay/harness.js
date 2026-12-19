import { createMongoResearchStore } from "@buydy/se-agent";

function matches(doc, query) {
  if (!query || typeof query !== "object") return true;
  return Object.entries(query).every(([key, expected]) => {
    if (key === "$or") return expected.some((part) => matches(doc, part));
    if (key === "$and") return expected.every((part) => matches(doc, part));
    const value = doc?.[key];
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("$in" in expected) return expected.$in.includes(value);
      // Mongo: a missing field is not equal to the value.
      if ("$ne" in expected) return value !== expected.$ne;
      if ("$gt" in expected) return value > expected.$gt;
      if ("$gte" in expected) return value >= expected.$gte;
      return false;
    }
    return value === expected;
  });
}

function applyUpdate(doc, update = {}) {
  if (update.$set) Object.assign(doc, update.$set);
  if (update.$inc) {
    for (const [key, amount] of Object.entries(update.$inc)) {
      doc[key] = (Number(doc[key]) || 0) + amount;
    }
  }
}

function collection(docs) {
  return {
    async createIndex() {},
    async insertOne(doc) {
      docs.push(structuredClone(doc));
      return { insertedId: docs.length };
    },
    async insertMany(list) {
      for (const doc of list) docs.push(structuredClone(doc));
      return { insertedCount: list.length };
    },
    async findOne(filter = {}) {
      const found = docs.find((doc) => matches(doc, filter));
      return found ? structuredClone(found) : null;
    },
    find(filter = {}) {
      let rows = docs.filter((doc) => matches(doc, filter));
      const cursor = {
        sort(spec = {}) {
          const [key, dir] = Object.entries(spec)[0] || [];
          if (key) {
            rows = [...rows].sort((left, right) => {
              if (left[key] === right[key]) return 0;
              if (left[key] > right[key]) return dir;
              return -dir;
            });
          }
          return cursor;
        },
        limit(count) {
          rows = rows.slice(0, count);
          return cursor;
        },
        async next() {
          return rows[0] ? structuredClone(rows[0]) : null;
        },
        async toArray() {
          return rows.map((row) => structuredClone(row));
        },
      };
      return cursor;
    },
    async updateOne(filter, update, options = {}) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index < 0) {
        if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
        const doc = {};
        applyUpdate(doc, update);
        for (const [key, value] of Object.entries(filter)) {
          if (value && typeof value === "object") continue;
          if (doc[key] === undefined) doc[key] = value;
        }
        docs.push(doc);
        return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 };
      }
      applyUpdate(docs[index], update);
      return { matchedCount: 1, modifiedCount: 1 };
    },
    async findOneAndUpdate(filter, update) {
      const index = docs.findIndex((doc) => matches(doc, filter));
      if (index < 0) return null;
      applyUpdate(docs[index], update);
      return structuredClone(docs[index]);
    },
    async deleteMany(filter = {}) {
      const kept = docs.filter((doc) => !matches(doc, filter));
      const deletedCount = docs.length - kept.length;
      docs.length = 0;
      docs.push(...kept);
      return { deletedCount };
    },
  };
}

/** In-process stand-in for the four research collections. No network and no markets_data writes. */
export function createDocumentDb() {
  const buckets = new Map();
  return {
    collection(name) {
      if (!buckets.has(name)) buckets.set(name, []);
      return collection(buckets.get(name));
    },
    documents(name) {
      return buckets.get(name) || [];
    },
  };
}

export function createReplayStore() {
  const db = createDocumentDb();
  const store = createMongoResearchStore({
    userId: "replay-owner",
    getDb: async () => db,
  });
  return { db, store };
}

/**
 * Fixed model replies. Never calls Ollama.
 *
 * @param {Array<{ text?: string, toolUseBlocks?: object[] }>} replies
 */
export function scriptedModel(replies) {
  const seen = [];
  let index = 0;
  return {
    seen,
    async completeMessages({ messages } = {}) {
      seen.push(messages);
      const reply = replies[Math.min(index, replies.length - 1)] || {};
      index += 1;
      const toolUseBlocks = Array.isArray(reply.toolUseBlocks) ? reply.toolUseBlocks : [];
      return {
        stopReason: toolUseBlocks.length ? "tool_use" : "end_turn",
        text: reply.text || "",
        thinking: "",
        content: reply.text || "",
        toolUseBlocks,
        usage: { inputTokens: 20, outputTokens: 10 },
        truncated: false,
      };
    },
  };
}

/** Broker double. placeOrder throws so a replay cannot send a live order. */
export function stubBroker(overrides = {}) {
  return {
    async getPositions() {
      return overrides.positions || [];
    },
    async listOpenOrders() {
      return overrides.orders || [];
    },
    async getAccountSummary() {
      return overrides.account || { netLiquidationUsd: 100_000, cash: 100_000 };
    },
    placeOrder() {
      throw new Error("live order refused");
    },
  };
}

export function admittedStock(symbol, sector, industry, raw = {}, percentiles = {}) {
  const rawValues = {
    ValuationDCF_Upside: 0.8,
    CashROECurrent: 0.12,
    CfoToNetIncomeCurrent: 1.2,
    FCFConversionCurrent: 0.8,
    LoserDislocationScore: 0.2,
    PriceChange6M: -0.1,
    FCFYieldCurrent: 0.02,
    MultipleCompression1Y: 0.1,
    NetDebtToEBITDACurrent: 1.5,
    ...raw,
  };
  return {
    symbol,
    type: "stock",
    sector,
    industry,
    dcfQuality: "HIGH",
    upsidePct: 0.8,
    filingUnread: false,
    cashQuality: {
      quality: "HIGH",
      cashRoe: rawValues.CashROECurrent,
      cfoToNetIncome: rawValues.CfoToNetIncomeCurrent,
      fcfConversion: rawValues.FCFConversionCurrent,
      reasonCode: null,
    },
    raw: rawValues,
    percentiles: {
      sector: {
        LoserDislocationScore: 0.5,
        PriceChange6M: 0.5,
        FCFYieldCurrent: 0.5,
        MultipleCompression1Y: 0.5,
        NetDebtToEBITDACurrent: 0.6,
        ...(percentiles.sector || {}),
      },
      industry: {
        NetDebtToEBITDACurrent: 0.6,
        FCFYieldCurrent: 0.5,
        ...(percentiles.industry || {}),
      },
    },
  };
}
