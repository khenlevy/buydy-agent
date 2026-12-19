import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resolveStrategySettingsFromEnv,
  STRATEGY_MODES,
} from "../../src/decisions/entryDefaults.js";
import { resolveRiskLimitsFromEnv } from "../../src/execution/riskGate/limits.js";

describe("resolveStrategySettingsFromEnv", () => {
  it("uses the pinned defaults when the env is empty", () => {
    const settings = resolveStrategySettingsFromEnv({});
    assert.equal(settings.minSharedRounds, 12);
    assert.equal(settings.qualityGate, "shadow");
    assert.equal(settings.momentumGate, "shadow");
    assert.equal(settings.trailingExit, "shadow");
    assert.equal(settings.stagnationRotation, "shadow");
    assert.equal(settings.riskParitySizing, "shadow");
    assert.equal(settings.trailActivatePct, 12);
    assert.equal(settings.trailAtrMult, 1.5);
    assert.equal(settings.stagnationTradingDays, 20);
    assert.equal(settings.stagnationMaxGainPct, 2.5);
    assert.equal(settings.targetAtrPct, 2);
    assert.equal(settings.earningsBlockDays, 5);
    assert.deepEqual([...STRATEGY_MODES], ["off", "shadow", "enforce"]);
  });

  it("parses modes and numbers, and turns an unknown mode off", () => {
    const settings = resolveStrategySettingsFromEnv({
      AGENT_STRATEGY_QUALITY_GATE: "enforce",
      AGENT_STRATEGY_MOMENTUM_GATE: "sometimes",
      AGENT_SLATE_MIN_SHARED_ROUNDS: "8",
      AGENT_STRATEGY_TRAIL_ATR_MULT: "1.5",
    });
    assert.equal(settings.qualityGate, "enforce");
    assert.equal(settings.momentumGate, "off");
    assert.equal(settings.minSharedRounds, 8);
    assert.equal(settings.trailAtrMult, 1.5);
  });

  it("rides on the risk limits object", () => {
    const limits = resolveRiskLimitsFromEnv({ AGENT_STRATEGY_TRAILING_EXIT: "off" });
    assert.equal(limits.strategy.trailingExit, "off");
    assert.equal(limits.strategy.minSharedRounds, 12);
  });
});
