import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { computeDeterministicTradeSizing, createBrokerTools } from "../../src/tools/brokerTools.js";

const ACCOUNT = {
  netLiquidationUsd: 100_000,
  cashUsd: 60_000,
  equityUsd: 100_000,
};
const POSITIONS = [{ symbol: "AAPL.US", quantity: 40, marketValueUsd: 8000, avgCost: 150 }];

function stubBroker(log = []) {
  return {
    userId: "local-owner",
    tenantId: "local-owner",
    getAccountSummary: async () => ({ ...ACCOUNT, rawSummary: { big: 1 } }),
    getPositions: async () => POSITIONS,
    listOpenOrders: async () => [],
    // Lots as the broker's contract rules report them; unknown symbols have none.
    getContractLot: async (symbol) =>
      ({ "0700.HK": { lotSize: 100, minSize: 100 }, "AAPL.US": { lotSize: 1, minSize: 1 } })[
        symbol
      ] || null,
    resolveInstrumentConid: async (symbol, opts) => ({
      conid: 1,
      symbol,
      opts,
    }),
    previewOrder: async (order) => {
      log.push({ preview: order });
      return { whatIf: true };
    },
    placeOrder: async (order) => {
      log.push({ place: order });
      return { placed: true };
    },
  };
}

describe("computeDeterministicTradeSizing", () => {
  it("sizes a buy with default stop and fair-value target", () => {
    const sized = computeDeterministicTradeSizing(
      { buydySymbol: "msft.us", limitPrice: 400, fairValue: 520 },
      ACCOUNT,
      POSITIONS,
      {},
      []
    );
    assert.equal(sized.buydySymbol, "MSFT.US");
    assert.equal(sized.side, "BUY");
    assert.equal(sized.sizing.stopLossPrice, 372);
    assert.equal(sized.sizing.takeProfitPrice, 520);
    assert.equal(sized.sizing.upsideToFairValuePct, 30);
    assert.equal(sized.readyOrderPayload.thesis, "Sized via deterministic risk/reward model");
    assert.equal(sized.existingPosition, null);
  });

  it("ignores a fair value below the limit and uses the take-profit percent", () => {
    const sized = computeDeterministicTradeSizing(
      {
        buydySymbol: "MSFT.US",
        limitPrice: 400,
        fairValue: 300,
        takeProfitPct: 10,
      },
      ACCOUNT,
      POSITIONS
    );
    assert.equal(sized.sizing.takeProfitPrice, 440);
    assert.equal(sized.sizing.upsideToFairValuePct, -25);
  });

  it("sells the full holding or a trimmed share of it", () => {
    const full = computeDeterministicTradeSizing(
      { buydySymbol: "AAPL.US", side: "sell", limitPrice: 200 },
      ACCOUNT,
      POSITIONS
    );
    assert.equal(full.side, "SELL");
    assert.equal(full.sizing.recommendedQuantity, 40);
    assert.equal(full.sizing.notionalUsd, 8000);
    assert.equal(full.readyOrderPayload.thesis, "Exit AAPL.US (40 sh)");
    const trim = computeDeterministicTradeSizing(
      { buydySymbol: "AAPL.US", side: "SELL", limitPrice: 200, trimPct: 25 },
      ACCOUNT,
      POSITIONS
    );
    assert.equal(trim.sizing.recommendedQuantity, 10);
  });

  it("recommends zero shares when selling a name that is not held", () => {
    const sized = computeDeterministicTradeSizing(
      { buydySymbol: "NONE.US", side: "SELL", limitPrice: 200 },
      ACCOUNT,
      POSITIONS
    );
    assert.equal(sized.existingPosition, null);
    assert.equal(sized.sizing.recommendedQuantity, 0);
    assert.equal(sized.sizing.notionalUsd, 0);
  });

  it("requires a positive limit price", () => {
    assert.throws(
      () => computeDeterministicTradeSizing({ buydySymbol: "A.US", limitPrice: 0 }),
      /Positive numeric limitPrice is required/
    );
  });
});

describe("createBrokerTools", () => {
  it("omits place_limit_order unless placement is allowed and shares the order schema", () => {
    assert.deepEqual(createBrokerTools(null), []);
    const readOnly = createBrokerTools(stubBroker());
    assert.deepEqual(
      readOnly.map((tool) => tool.name),
      [
        "get_broker_account_and_positions",
        "calculate_trade_sizing_and_risk",
        "resolve_broker_instrument",
        "preview_limit_order",
      ]
    );
    const armed = createBrokerTools(stubBroker(), {
      allowOrderPlacement: true,
    });
    const preview = armed.find((tool) => tool.name === "preview_limit_order");
    const place = armed.find((tool) => tool.name === "place_limit_order");
    assert.deepEqual(place.input_schema, preview.input_schema);
    assert.deepEqual(preview.input_schema.required, [
      "buydySymbol",
      "side",
      "quantity",
      "limitPrice",
      "thesis",
    ]);
  });

  it("strips the raw account summary and passes instrument options through", async () => {
    const tools = createBrokerTools(stubBroker());
    const byName = (name) => tools.find((tool) => tool.name === name);
    const read = await byName("get_broker_account_and_positions").execute({});
    assert.equal(read.account.rawSummary, undefined);
    assert.equal(read.positions.length, 1);
    const resolved = await byName("resolve_broker_instrument").execute({
      buydySymbol: "MSFT.US",
      isin: "I",
      currency: "USD",
    });
    assert.deepEqual(resolved, {
      conid: 1,
      symbol: "MSFT.US",
      opts: { isin: "I", currency: "USD" },
    });
  });

  it("refuses an order the risk gate rejects and floors a buy to its board lot", async () => {
    const log = [];
    const tools = createBrokerTools(stubBroker(log), {
      allowOrderPlacement: true,
    });
    const place = tools.find((tool) => tool.name === "place_limit_order");
    await assert.rejects(
      place.execute({
        buydySymbol: "AAPL.US",
        side: "SELL",
        quantity: 1,
        limitPrice: -5,
        thesis: "x",
      }),
      (error) => error.statusCode === 400 && /^Order rejected by riskGate: /.test(error.message)
    );
    await assert.rejects(
      place.execute({
        buydySymbol: "0700.HK",
        side: "BUY",
        quantity: 5,
        limitPrice: 300,
        thesis: "x",
      }),
      (error) => error.code === "EXCEEDS_LOT_BUDGET" && error.statusCode === 400
    );
    await assert.rejects(
      place.execute({
        buydySymbol: "VOD.LSE",
        side: "BUY",
        quantity: 5,
        limitPrice: 1,
        thesis: "x",
      }),
      (error) => error.code === "LOT_SIZE_UNKNOWN" && error.reason === "lot_size_unknown"
    );
    assert.equal(log.length, 0);
  });
});
