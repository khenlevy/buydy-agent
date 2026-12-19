import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  assessDisclosureItem,
  attachPostSnapshotDisclosures,
  summarizeDisclosureAccess,
  unreachableDisclosureRead,
} from "../../src/disclosures/disclosureAccess.js";
import { createApiDataProvider } from "../../src/providers/createApiDataProvider.js";

describe("disclosure access for the agent", () => {
  it("marks a filing with a document URL as metadata-reachable", () => {
    const item = assessDisclosureItem({
      _id: "nw-1",
      title: "Q3 report",
      parseStatus: "parsed",
      attachments: [{ url: "https://newsweb.example/q3.pdf", fileType: "pdf", isPrimary: true }],
    });
    assert.equal(item.access, "reachable_metadata");
    assert.equal(item.primaryUrl, "https://newsweb.example/q3.pdf");
  });

  it("marks a download failure and a missing attachment as unreachable", () => {
    const failed = assessDisclosureItem(
      { _id: "nw-2", title: "Annual", attachments: [{ url: "https://x/a.pdf", fileType: "pdf" }] },
      { reasonCodeIfEmpty: "attachment_download_failed", succeeded: false }
    );
    const missing = assessDisclosureItem({
      _id: "nw-3",
      title: "Notice",
      externalUrl: "https://newsweb.example/notice",
      attachments: [],
    });
    const summary = summarizeDisclosureAccess([failed, missing]);
    assert.equal(failed.access, "unreachable");
    assert.equal(failed.reasonCode, "attachment_download_failed");
    assert.equal(missing.reasonCode, "no_attachment_url");
    assert.equal(summary.counts.unreachable, 2);
    assert.equal(summary.unreachable[0].id, "nw-2");
  });

  it("a missing filing route returns lists, not undefined, and leaves the case unchanged", async () => {
    const read = unreachableDisclosureRead(
      { symbol: "AAPL.US", companyKey: "aapl", region: "us" },
      { message: "no answer in 75s", statusCode: null, transportReason: "api_timeout" }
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
    const caseDoc = { symbol: "AAPL.US", findings: { metricsAsOf: "2026-01-01T00:00:00.000Z" } };
    assert.equal(await attachPostSnapshotDisclosures(null, caseDoc), caseDoc);
  });

  it("the provider surfaces api_timeout and http status without opening a database", async () => {
    const timeout = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      fetchFn: async () => {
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

    const missing = createApiDataProvider({
      baseUrl: "http://127.0.0.1:3001",
      fetchFn: async () => ({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ error: "missing" }),
      }),
    });
    const http = await missing.getCompanyDisclosures({ symbol: "AAPL.US", companyKey: "aapl" });
    assert.equal(http.reason, "disclosure_api_unreachable");
    assert.equal(http.statusCode, 404);
    assert.equal(http.transportReason, "api_unavailable");
    assert.equal(http.query.companyKey, "aapl");
    assert.ok(Array.isArray(http.fundamentals));
  });
});
