/**
 * Audit row payloads of one trader cycle. Field names and order are the trace contract
 * (`logs/agent-trader/agent-trader-YYYY-MM-DD.log`, trace.html); do not rename.
 */

export function indexLoadRow(indexLoad) {
  return {
    kind: "index_load",
    ok: indexLoad.ok,
    count: indexLoad.count,
    error: indexLoad.error,
  };
}

export function liveShockRow(liveShock) {
  return {
    kind: "live_shock",
    skipped: liveShock.skipped || null,
    promoted: liveShock.promoted ?? null,
    cleared: liveShock.cleared ?? null,
    watched: liveShock.watched ?? null,
    checked: liveShock.checked ?? null,
    quoteFailures: liveShock.quoteFailures ?? null,
    error: liveShock.error || null,
  };
}

export function cycleStartRow({
  broker,
  dataProvider,
  allowOrderPlacement,
  traderPolicy,
  ibkrReady,
  haltActive,
  liveGate = null,
  accountId = null,
}) {
  return {
    kind: "cycle_start",
    brokerKind: broker.kind,
    dataProviderKind: dataProvider.kind,
    allowOrderPlacement,
    ...(liveGate
      ? {
          realMoney: liveGate.realMoney,
          liveArmed: liveGate.armed,
          liveGateReasons: liveGate.reasons,
          positionScope: liveGate.positionScope,
        }
      : {}),
    nextViewId: traderPolicy.nextViewId,
    liveRuleCount: traderPolicy.liveRules.length,
    avoidCount: traderPolicy.avoidSymbols.length,
    ibkrReady,
    executionBroker: broker.kind,
    haltActive,
    accountId,
  };
}

export function cycleDoneRow({ result, durationMs, broker, allowOrderPlacement, outcome }) {
  return {
    kind: "cycle",
    durationMs,
    provider: result.provider,
    model: result.model,
    brokerKind: broker.kind,
    allowOrderPlacement,
    stopReason: result.stopReason,
    iterations: result.iterations,
    toolCount: result.toolCalls.length,
    read: result.usage?.inputTokens || 0,
    write: result.usage?.outputTokens || 0,
    stepCap: result.quotas?.maxIterations || null,
    toolCap: result.quotas?.maxToolCallsPerRun || null,
    textCap: result.quotas?.maxTokensPerRun || null,
    answer: result.answer,
    ...outcome,
  };
}

function boardRow(row) {
  return {
    symbol: row.symbol,
    type: row.type || "stock",
    score: row.score ?? null,
    reason: row.reason || "",
    compared: Array.isArray(row.compared) ? row.compared : [],
  };
}

export function policyRow({ learnedPolicy, durationMs, persist, outcome }) {
  const memory = persist?.memory;
  return {
    kind: "policy",
    durationMs,
    nextViewId: learnedPolicy.nextViewId,
    liveReasonCodes: learnedPolicy.liveReasonCodes,
    liveRuleCount: learnedPolicy.liveRules.length,
    avoidCount: learnedPolicy.avoidSymbols.length,
    cycleCount: learnedPolicy.cycleCount,
    opportunities: (memory?.opportunities || []).map(boardRow),
    droppedOpportunity: memory?.droppedOpportunity || null,
    investigating: memory?.investigating || null,
    nextFocus: memory?.nextFocus || null,
    ...outcome,
    halt: persist?.halt || null,
  };
}
