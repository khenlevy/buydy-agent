import assert from "node:assert/strict";
import { test } from "node:test";
import { createLotRefusalAlert } from "../../src/lotRefusalAlert.js";

function refusal(exchange, evaluatedAt, extra = {}) {
  return {
    placed: false,
    reason: "lot_size_unknown",
    symbol: `AAA.${exchange}`,
    session: { known: true, isOpen: true, exchange },
    evaluatedAt,
    ...extra,
  };
}

test("warns once at the third unknown-lot refusal per venue and trading date", () => {
  const alerts = [];
  const observe = createLotRefusalAlert((_message, fields) => alerts.push(fields));
  const friday = "2026-12-11T15:00:00Z";
  observe(refusal("SA", friday));
  observe(refusal("SA", friday, { reason: "EXCEEDS_LOT_BUDGET" }));
  observe(refusal("SA", friday, { placed: true }));
  observe(refusal("SA", friday, { session: { known: true, isOpen: false, exchange: "SA" } }));
  observe(refusal("BYBIT", friday));
  observe(refusal("TO", friday));
  observe(refusal("SA", friday));
  assert.equal(alerts.length, 0);

  observe(refusal("SA", friday));
  observe(refusal("SA", friday));
  observe(refusal("TO", friday));
  assert.deepEqual(alerts, [
    {
      action: "buyLotRefusalsClustered",
      reason: "lot_size_unknown_cluster",
      exchange: "SA",
      tradingDate: "2026-12-11",
      count: 3,
      symbol: "AAA.SA",
    },
  ]);
  observe(refusal("TO", friday));
  assert.equal(alerts[1].exchange, "TO");

  const monday = "2026-12-14T15:00:00Z";
  observe(refusal("SA", monday));
  observe(refusal("SA", monday));
  assert.equal(alerts.length, 2);
  observe(refusal("SA", monday));
  assert.equal(alerts[2].tradingDate, "2026-12-14");
});

test("uses the exchange-local date and combines exchange aliases", () => {
  const alerts = [];
  const observe = createLotRefusalAlert((_message, fields) => alerts.push(fields));
  // The Sydney trading day crosses midnight UTC.
  observe(refusal("AU", "2026-12-10T23:30:00Z"));
  observe(refusal("AU", "2026-12-11T00:30:00Z"));
  observe(refusal("AU", "2026-12-11T01:30:00Z"));
  assert.equal(alerts[0].tradingDate, "2026-12-11");

  const at = "2026-12-11T10:00:00Z";
  observe(refusal("XBRU", at));
  observe(refusal("BR", at));
  observe(refusal("XBRU", at));
  assert.equal(alerts[1].exchange, "BR");
});
