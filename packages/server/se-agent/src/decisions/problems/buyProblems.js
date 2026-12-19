import { inspectBuyQualityBar, MIN_DCF_UPSIDE } from "../buyQualityBar.js";
import { seatDecisionFact } from "../decisionFocus.js";
import { metricLocator } from "./metricLocator.js";
import { problemRow, upper } from "./problemRow.js";

const DCF_REASON_LOCATOR = Object.freeze({
  field: "valuationDCF.reasonCode",
  collection: "metrics",
  path: "metrics.valuationDCF.metadata.reasonCode",
  job: "syncMetricsValuationLargeCap",
});

function etfLabelProblem(symbol, { kind, value }) {
  const locator = metricLocator("etfLabel");
  const problem = value
    ? `${symbol} label is ${value}. ${locator.path} does not include buyback.`
    : `Missing label on ${symbol}. ${locator.path} is absent.`;
  return problemRow({ symbol, decision: "buy", kind, locator, problem });
}

function dcfQualityProblem(symbol, { value, reasonCode }) {
  const qualityPath = metricLocator("valuationDCF.quality");
  const codePath = DCF_REASON_LOCATOR;
  const row = (kind, locator, problem) =>
    problemRow({ symbol, decision: "buy", kind, locator, reasonCode, problem });
  if (reasonCode === "MISSING_DATA") {
    return row(
      "absent",
      codePath,
      `${symbol} DCF is MISSING_DATA. ${codePath.path} is MISSING_DATA.`
    );
  }
  if (!value) {
    return row(
      "absent",
      qualityPath,
      `Missing DCF quality on ${symbol}. ${qualityPath.path} is absent.`
    );
  }
  const locator = reasonCode ? codePath : qualityPath;
  const reason = reasonCode
    ? ` ${locator.path} is ${reasonCode}.`
    : ` ${qualityPath.path} is ${value}.`;
  return row("blocks", locator, `${symbol} DCF quality is ${value}.${reason}`);
}

function dcfUpsideProblem(symbol, { kind, value }) {
  const locator = metricLocator("ValuationDCF_Upside");
  const problem =
    kind === "absent"
      ? `Missing ValuationDCF_Upside on ${symbol}. ${locator.path} is absent.`
      : `ValuationDCF_Upside on ${symbol} is ${value}. ${locator.path} is below ${MIN_DCF_UPSIDE}.`;
  return problemRow({ symbol, decision: "buy", kind, locator, problem });
}

function seatSignProblem(symbol, { field, kind, value }) {
  if (kind === "absent") {
    return problemRow({
      symbol,
      decision: "buy",
      kind: "absent",
      locator: {
        field,
        path: `seat.signs.${field}`,
        collection: "agent_trader_memory",
        job: "opportunitySlate",
      },
      problem: `The seat for ${symbol} does not carry ${field}. seat.signs.${field} is absent.`,
    });
  }
  const locator = metricLocator(field);
  return problemRow({
    symbol,
    decision: "buy",
    kind: "blocks",
    locator,
    problem: `${field} on ${symbol} is ${value}. ${locator.path} is stored and not above zero.`,
  });
}

/** First buy-bar failure field -> problem builder. Any other field is a seat sign. */
const BUY_PROBLEM_BY_FIELD = Object.freeze({
  etfLabel: etfLabelProblem,
  "valuationDCF.quality": dcfQualityProblem,
  ValuationDCF_Upside: dcfUpsideProblem,
});

function buyProblem(row) {
  const symbol = upper(row?.symbol);
  if (!symbol) return null;
  const check = inspectBuyQualityBar(row);
  if (check.clears || !check.firstFailure) return null;
  const build = BUY_PROBLEM_BY_FIELD[check.firstFailure.field] || seatSignProblem;
  return build(symbol, check.firstFailure);
}

function seatProblem(row) {
  const seat = seatDecisionFact(row);
  if (!seat || seat.complete) return null;
  const gap = (row.compared || []).find(
    (item) => item?.peer && (item.result === "missing_here" || item.result === "missing_other")
  );
  if (!gap) return null;
  const lacks = gap.result === "missing_here" ? upper(row.symbol) : upper(gap.otherSymbol);
  if (!lacks) return null;
  const locator = gap.metricId
    ? metricLocator(gap.metricId)
    : { field: String(gap.metric || "missing") };
  const where = locator.path ? ` ${locator.path} is absent.` : "";
  return problemRow({
    symbol: lacks,
    decision: "seat",
    kind: "absent",
    locator,
    problem: `${seat.text}${where}`,
  });
}

/**
 * Unclear yes/no calls on one seated name. A finished call is not included.
 * `absent` is a missing stored field. `blocks` is a stored value that fails the bar.
 * @param {object} row
 */
export function unclearDecisionProblems(row) {
  const symbol = upper(row?.symbol);
  if (!symbol) return [];
  return [seatProblem(row), buyProblem(row)].filter(Boolean);
}
