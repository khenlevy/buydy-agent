import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  attachPostSnapshotDisclosures,
  unreachableDisclosureRead,
} from "../../src/disclosures/disclosureAccess.js";
import { createApiDataProvider } from "../../src/providers/createApiDataProvider.js";

describe("disclosure access for the agent", () => {
  it("a missing filing route returns lists, not undefined, and leaves the case unchanged", async () => {
    const read = unreachableDisclosureRead(
      { symbol: "AAPL.US", companyKey: "aapl", region: "us" },
      {
        message: "no answer in 75s",
        statusCode: null,
        transportReason: "api_timeout",
      }
    );
    assert.equal(read.reason, "disclosure_api_unreachable");
    assert.equal(read.error, "disclosure_api_unreachable");
    assert.equal(read.transportReason, "api_timeout");
    assert.equal(read.statusCode, null);
    assert.deepEqual(read.items, []);
    assert.deepEqual(read.unreachable, []);
    assert.deepEqual(read.fundamentals, []);
    assert.deepEqual(read.counts, { items: 0, reachable: 0, unreachable: 0 });
    assert.equal(read.query.symbol, "AAPL.US");
    const caseDoc = {
      symbol: "AAPL.US",
      findings: { metricsAsOf: "2026-01-01T00:00:00.000Z" },
    };
    assert.equal(await attachPostSnapshotDisclosures(null, caseDoc), caseDoc);
  });

  it("the provider surfaces api_timeout and http status without opening a database", async () => {
    let timeoutCalls = 0;
    const timeout = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      sleep: async () => {},
      fetchFn: async () => {
        timeoutCalls += 1;
        const err = new Error("no answer in 75s");
        err.name = "TimeoutError";
        throw err;
      },
    });
    const timed = await timeout.getCompanyDisclosures({ symbol: "AAPL.US" });
    assert.equal(timed.reason, "disclosure_api_unreachable");
    assert.equal(timed.transportReason, "api_timeout");
    assert.deepEqual(timed.items, []);
    assert.equal(timed.statusCode, null);
    assert.equal(timeoutCalls, 3, "a timeout is retried twice");

    let missingCalls = 0;
    const missing = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      sleep: async () => {},
      fetchFn: async () => (
        missingCalls++,
        {
          ok: false,
          status: 404,
          text: async () => JSON.stringify({ error: "missing" }),
        }
      ),
    });
    const http = await missing.getCompanyDisclosures({
      symbol: "AAPL.US",
      companyKey: "aapl",
    });
    assert.equal(http.reason, "disclosure_api_unreachable");
    assert.equal(http.statusCode, 404);
    assert.equal(http.transportReason, "api_unavailable");
    assert.equal(http.query.companyKey, "aapl");
    assert.ok(Array.isArray(http.fundamentals));
    assert.equal(missingCalls, 1, "a 404 is not retried");
  });

  it("a 503 heals on retry and the count reaches the case", async () => {
    let calls = 0;
    const urls = [];
    const provider = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      sleep: async () => {},
      fetchFn: async (url) => {
        calls += 1;
        urls.push(String(url));
        if (calls === 1) {
          return {
            ok: false,
            status: 503,
            text: async () => '{"code":"disclosures_unavailable"}',
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              items: [],
              counts: { items: 0 },
              publishedAfterCount: 2,
            }),
        };
      },
    });
    const caseDoc = {
      symbol: "NHY.OL",
      findings: { metricsAsOf: "2026-12-01T00:00:00.000Z" },
    };
    const out = await attachPostSnapshotDisclosures(provider, caseDoc);
    assert.equal(calls, 2);
    assert.match(urls[1], /publishedAfter=2026-12-01/);
    assert.deepEqual(out.findings.postSnapshotDisclosures, {
      count: 2,
      asOf: "2026-12-01T00:00:00.000Z",
    });
    assert.equal(out.findings.metricsAsOf, "2026-12-01T00:00:00.000Z");
  });

  it("a failed count leaves the case unchanged instead of claiming zero filings", async () => {
    const caseDoc = {
      symbol: "NHY.OL",
      findings: { metricsAsOf: "2026-12-01T00:00:00.000Z" },
    };
    const down = {
      getCompanyDisclosures: async (f) => unreachableDisclosureRead(f),
    };
    assert.equal(await attachPostSnapshotDisclosures(down, caseDoc), caseDoc);
    const noSnapshot = { symbol: "NHY.OL", findings: {} };
    const ok = {
      getCompanyDisclosures: async () => ({ publishedAfterCount: 0 }),
    };
    assert.equal(await attachPostSnapshotDisclosures(ok, noSnapshot), noSnapshot);
    const zero = await attachPostSnapshotDisclosures(ok, caseDoc);
    assert.equal(zero.findings.postSnapshotDisclosures.count, 0);
  });
});
