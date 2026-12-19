import {
  BUY_QUALITY_CASH_IDS,
  clearsBuyQualityBar,
  MIN_DCF_UPSIDE,
  readCashQuality,
} from "@buydy/se-agent-gateway";
import { finiteReading } from "../shared/numbers.js";

export { BUY_QUALITY_CASH_IDS, clearsBuyQualityBar, MIN_DCF_UPSIDE };

/**
 * Single diagnostic inspector for a stock or ETF against the buy quality bar.
 * Distinguishes stored failures (`blocks`) from missing fields (`absent`).
 *
 * @param {{ type?: string, dcfQuality?: string|null, dcfReason?: string|null, etfLabel?: string|null, upsidePct?: number|null, signs?: object }} row
 */
export function inspectBuyQualityBar(row = {}) {
  if (row?.type === "etf") {
    const label = String(row.etfLabel || "").trim();
    const clears = label.toLowerCase() === "buyback";
    return {
      clears,
      failsStored: Boolean(label) && !clears,
      firstFailure: clears
        ? null
        : {
            field: "etfLabel",
            kind: label ? "blocks" : "absent",
            value: label || null,
          },
      blockers: clears ? [] : [`fund label is ${label || "unlabeled"}; requires buyback`],
    };
  }

  const quality = String(row?.dcfQuality || "")
    .trim()
    .toUpperCase();
  const reasonCode = row?.dcfReason ? String(row.dcfReason) : null;
  const signs = row?.signs && typeof row.signs === "object" ? row.signs : {};
  const upside = finiteReading(signs.ValuationDCF_Upside ?? row?.upsidePct);

  let firstFailure = null;
  let failsStored = false;
  const blockers = [];

  if (quality !== "HIGH") {
    const absent = !quality || reasonCode === "MISSING_DATA";
    if (!absent) failsStored = true;
    firstFailure = {
      field: "valuationDCF.quality",
      kind: absent ? "absent" : "blocks",
      value: quality || null,
      reasonCode,
    };
    blockers.push(`DCF quality is ${quality || "missing"} (needs HIGH)`);
  }

  if (upside == null) {
    if (!firstFailure) {
      firstFailure = { field: "ValuationDCF_Upside", kind: "absent", value: null };
    }
    blockers.push(`ValuationDCF_Upside missing (needs >= ${MIN_DCF_UPSIDE})`);
  } else if (upside < MIN_DCF_UPSIDE) {
    failsStored = true;
    if (!firstFailure) {
      firstFailure = { field: "ValuationDCF_Upside", kind: "blocks", value: upside };
    }
    blockers.push(`ValuationDCF_Upside ${Number(upside.toFixed(4))} < ${MIN_DCF_UPSIDE}`);
  }

  const {
    cash,
    quality: cashQuality,
    stale,
    ratios,
  } = readCashQuality(row, (id) => finiteReading(signs[id]), finiteReading);
  const cashRatios = BUY_QUALITY_CASH_IDS.map((id, i) => [id, ratios[i]]);
  if (cashQuality !== "HIGH") {
    const absent = !cashQuality || cashQuality === "N/A";
    if (!absent) failsStored = true;
    if (!firstFailure) {
      firstFailure = {
        field: "cashQuality.quality",
        kind: absent ? "absent" : "blocks",
        value: cashQuality || null,
        reasonCode: stale ? "STALE_STATEMENT" : cash?.reasonCode || null,
      };
    }
    const found = stale ? "from a statement over 18 months old" : cashQuality || "missing";
    blockers.push(`cash quality is ${found} (needs HIGH)`);
  }
  for (const [id, val] of cashRatios) {
    if (val == null) {
      if (!firstFailure) firstFailure = { field: id, kind: "absent", value: null };
      blockers.push(`${id} missing`);
    } else if (val <= 0) {
      failsStored = true;
      if (!firstFailure) firstFailure = { field: id, kind: "blocks", value: val };
      blockers.push(`${id} ${Number(val.toFixed(4))} <= 0`);
    }
  }

  const clears = firstFailure === null;
  return {
    clears,
    failsStored,
    firstFailure,
    blockers,
    values: { quality, upside, signs },
  };
}

/**
 * True when any already-stored reading on `row` disqualifies it from the buy bar.
 * Missing readings return `false` unless all bar fields are present and fail.
 */
export function rowFailsStoredBuyBar(row) {
  return inspectBuyQualityBar(row).failsStored;
}
