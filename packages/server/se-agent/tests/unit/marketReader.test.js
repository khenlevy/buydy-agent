import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiDataProvider, MARKET_PATH } from "../../src/providers/createApiDataProvider.js";
import { bindMarketReader } from "../../src/market/marketReader.js";
import { readMarketShadowComposites } from "../../src/shadow/compositeShadow.js";

function fakeFetch(routes, seen) {
  return async (url, init = {}) => {
    const path = new URL(url).pathname;
    seen.push({ path, method: init.method || "GET", body: init.body, headers: init.headers });
    const body = routes[path];
    return {
      ok: body !== undefined,
      status: body !== undefined ? 200 : 404,
      text: async () => JSON.stringify(body ?? { error: "nope" }),
    };
  };
}

test("market reads go to the Buydy API with the agent token", async () => {
  const seen = [];
  const provider = createApiDataProvider({
    baseUrl: "https://app.buydy.co/",
    headers: { authorization: "Bearer bdy_agt_x" },
    fetchFn: fakeFetch(
      {
        [`${MARKET_PATH}/opportunity-index`]: { docs: [{ symbol: "AAA.US" }] },
        [`${MARKET_PATH}/dossier/AAA.US`]: { dossierLines: ["a: 1"] },
        [`${MARKET_PATH}/index-touch/GSPC.INDX`]: { index: { symbol: "GSPC.INDX", touched: null } },
        [`${MARKET_PATH}/seat-readings`]: { readings: { "AAA.US": { priceUsd: 10 } } },
        [`${MARKET_PATH}/shadow-composites`]: { composites: { "AAA.US": { score: 50 } } },
      },
      seen
    ),
  });
  assert.deepEqual(await provider.readOpportunityIndex(["US"]), [{ symbol: "AAA.US" }]);
  assert.deepEqual(await provider.readDossierLines("AAA.US"), ["a: 1"]);
  assert.deepEqual(await provider.readIndexTouched("GSPC.INDX"), {
    symbol: "GSPC.INDX",
    touched: null,
  });
  assert.deepEqual(await provider.readSeatReadings(["AAA.US"], { etfLabels: {} }), {
    "AAA.US": { priceUsd: 10 },
  });
  assert.equal(seen[0].method, "POST");
  assert.deepEqual(JSON.parse(seen[0].body), { exchanges: ["US"] });
  assert.equal(seen[0].headers.authorization, "Bearer bdy_agt_x");
  assert.equal(seen[0].headers["content-type"], "application/json");

  bindMarketReader(provider);
  try {
    const out = await readMarketShadowComposites(["aaa.us", "BBB.US"]);
    assert.deepEqual(out.get("AAA.US"), { score: 50 });
    assert.equal(out.get("BBB.US"), null);
  } finally {
    bindMarketReader(null);
  }
});

test("an unbound or failing reader leaves every composite null", async () => {
  const unbound = await readMarketShadowComposites(["AAA.US"]);
  assert.equal(unbound.get("AAA.US"), null);
  const failing = await readMarketShadowComposites(["AAA.US"], {
    reader: {
      readShadowComposites: async () => {
        throw new Error("api_unavailable");
      },
    },
  });
  assert.equal(failing.get("AAA.US"), null);
});
