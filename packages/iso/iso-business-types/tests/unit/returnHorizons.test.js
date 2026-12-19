import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PRICE_LEVEL_WINDOWS,
  RETURN_HORIZONS,
  RETURN_LOOKBACK_BUFFER,
  requiredTradingDays,
} from "../../src/returnHorizons.js";

describe("returnHorizons", () => {
  it("uses one required-length rule for every horizon", () => {
    const oneMonth = RETURN_HORIZONS.find((horizon) => horizon.id === "1M");
    assert.equal(requiredTradingDays(oneMonth), 30);
    const oneYear = RETURN_HORIZONS.find((horizon) => horizon.id === "1Y");
    assert.equal(requiredTradingDays(oneYear, RETURN_LOOKBACK_BUFFER), 260);
  });

  it("keeps level windows aligned with return horizons below one year", () => {
    for (const horizon of RETURN_HORIZONS) {
      const window = PRICE_LEVEL_WINDOWS[horizon.id];
      if (!window || horizon.id === "1Y") continue;
      assert.deepEqual(
        { ...window },
        { tradingDays: horizon.tradingDays, minTradingDays: horizon.minTradingDays }
      );
    }
    assert.deepEqual({ ...PRICE_LEVEL_WINDOWS["1Y"] }, { tradingDays: 252, minTradingDays: 220 });
  });
});
