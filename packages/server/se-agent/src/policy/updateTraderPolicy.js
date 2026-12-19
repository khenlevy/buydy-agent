export const DEFAULT_VIEW_ID = "top-triage-6m";
export const POLICY_PROMOTE_N = 8;
export const POLICY_RETIRE_WINDOW = 8;
export const POLICY_VIEW_MIN_N = 5;
export const POLICY_MAX_LIVE_RULES = 8;
export const POLICY_LOSS_AVOID_DAYS = 14;
export const POLICY_CRITIC_CYCLE_INTERVAL = 24;

export const POLICY_REASON_CODES = Object.freeze([
  "already_held",
  "same_issuer_other_listing",
  "secondary_listing",
  "working_order_exists",
  "adding_to_loser",
  "isin_unresolved",
  "filing_event_window",
  "filing_unreachable",
  "liquidity_exceeded",
  "liquidity_unknown",
  "sector_concentration",
  "country_concentration",
  "sector_unknown",
  "book_sector_unmapped",
  "thesis_invalidated",
  "policy_avoid",
  "policy_rule",
]);

const POLICY_REASON_SET = new Set(POLICY_REASON_CODES);

function roundUsd(n) {
  return Math.round(n * 100) / 100;
}

function expectancyUsd(n, sum) {
  if (!n) return 0;
  return roundUsd(sum / n);
}

export function emptyTraderPolicy() {
  return {
    rules: [],
    viewStats: {},
    archetypeStats: {},
    exchangeStats: {},
    sectorStats: {},
    industryStats: {},
    nextViewId: DEFAULT_VIEW_ID,
  };
}

function copyCountStats(source) {
  const out = {};
  for (const [key, stats] of Object.entries(source && typeof source === "object" ? source : {})) {
    out[key] = {
      n: Number(stats?.n) || 0,
      sumPnlUsd: Number(stats?.sumPnlUsd) || 0,
      expectancyUsd: Number(stats?.expectancyUsd) || 0,
    };
  }
  return out;
}

function addExcess(stats, key, excess) {
  const name = String(key || "").trim();
  if (!name || !Number.isFinite(excess)) return;
  const row = stats[name] || { n: 0, sumExcessPct: 0, meanExcessPct: 0 };
  row.n += 1;
  row.sumExcessPct += excess;
  row.meanExcessPct = row.sumExcessPct / row.n;
  stats[name] = row;
}

function copyAlphaStats(src) {
  const input = src && typeof src === "object" ? src : {};
  const copy = (bag) => {
    const out = {};
    for (const [key, row] of Object.entries(bag || {})) {
      const n = Number(row?.n) || 0;
      const sum = Number(row?.sumExcessPct) || 0;
      out[key] = { n, sumExcessPct: sum, meanExcessPct: n ? sum / n : 0 };
    }
    return out;
  };
  const byArchetype = copy(input.byArchetype);
  const byExitReason = copy(input.byExitReason);
  if (!Object.keys(byArchetype).length && !Object.keys(byExitReason).length) return null;
  return { byArchetype, byExitReason };
}

function addCount(stats, key, pnl) {
  const name = String(key || "").trim();
  if (!name) return;
  const row = stats[name] || { n: 0, sumPnlUsd: 0, expectancyUsd: 0 };
  row.n += 1;
  row.sumPnlUsd = roundUsd(row.sumPnlUsd + pnl);
  row.expectancyUsd = expectancyUsd(row.n, row.sumPnlUsd);
  stats[name] = row;
}

export function normalizeTraderPolicy(policy) {
  const src = policy && typeof policy === "object" ? policy : {};
  const rules = Array.isArray(src.rules)
    ? src.rules
        .filter((rule) => rule && rule.then === "skip" && rule.if?.reasonCode)
        .map((rule) => ({
          id: rule.id || `skip:${rule.if.reasonCode}`,
          if: { reasonCode: String(rule.if.reasonCode) },
          then: "skip",
          n: Number(rule.n) || 0,
          sumPnlUsd: Number(rule.sumPnlUsd) || 0,
          expectancyUsd: Number(rule.expectancyUsd) || 0,
          status: ["watch", "live", "retired"].includes(rule.status) ? rule.status : "watch",
          until: rule.until || null,
          recentPnl: Array.isArray(rule.recentPnl)
            ? rule.recentPnl
                .filter((n) => typeof n === "number" && Number.isFinite(n))
                .slice(-POLICY_RETIRE_WINDOW)
            : [],
        }))
    : [];
  const viewStats = copyCountStats(src.viewStats);
  const archetypeStats = copyCountStats(src.archetypeStats);
  const exchangeStats = copyCountStats(src.exchangeStats);
  const sectorStats = copyCountStats(src.sectorStats);
  const industryStats = copyCountStats(src.industryStats);
  const alphaStats = copyAlphaStats(src.alphaStats);
  return {
    rules,
    viewStats,
    archetypeStats,
    exchangeStats,
    sectorStats,
    industryStats,
    ...(alphaStats ? { alphaStats } : {}),
    nextViewId:
      typeof src.nextViewId === "string" && src.nextViewId.trim()
        ? src.nextViewId.trim()
        : DEFAULT_VIEW_ID,
  };
}

export function pruneExpiredAvoidSymbols(rows = [], now = new Date()) {
  const ts = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const seen = new Set();
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const symbol = String(row?.symbol || "")
      .trim()
      .toUpperCase();
    if (!symbol || seen.has(symbol)) continue;
    if (row.until && new Date(row.until).getTime() <= ts) continue;
    seen.add(symbol);
    out.push({
      symbol,
      until: row.until || null,
      reason: row.reason || null,
    });
  }
  return out.slice(0, 40);
}

function pickNextViewId(viewStats) {
  let bestId = null;
  let bestExp = -Infinity;
  for (const [viewId, stats] of Object.entries(viewStats)) {
    if (!stats || stats.n < POLICY_VIEW_MIN_N) continue;
    if (stats.expectancyUsd > bestExp) {
      bestExp = stats.expectancyUsd;
      bestId = viewId;
    }
  }
  return bestId || DEFAULT_VIEW_ID;
}

function addVerifiedLossAvoid(avoidSymbols, symbol, now) {
  const key = String(symbol || "")
    .trim()
    .toUpperCase();
  if (!key) return avoidSymbols;
  const until = new Date(
    now.getTime() + POLICY_LOSS_AVOID_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();
  const next = avoidSymbols.filter((row) => row.symbol !== key);
  next.unshift({ symbol: key, until, reason: "verified_loss" });
  return next.slice(0, 40);
}

/**
 * Score skip-only rules and view weights from verified closes.
 * Null / non-numeric P&L is ignored. `then` is always skip.
 *
 * @param {object} policy
 * @param {Array<object>} outcomes
 * @param {{ now?: Date, avoidSymbols?: Array<object> }} [options]
 */
export function updateTraderPolicy(policy = {}, outcomes = [], options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const next = normalizeTraderPolicy(policy);
  const rulesByCode = new Map(
    next.rules.map((rule) => [rule.if.reasonCode, { ...rule, recentPnl: [...rule.recentPnl] }])
  );
  const viewStats = { ...next.viewStats };
  const archetypeStats = { ...next.archetypeStats };
  const exchangeStats = { ...next.exchangeStats };
  const sectorStats = { ...next.sectorStats };
  const industryStats = { ...next.industryStats };
  const alphaStats = {
    byArchetype: { ...(next.alphaStats?.byArchetype || {}) },
    byExitReason: { ...(next.alphaStats?.byExitReason || {}) },
  };
  let avoidSymbols = pruneExpiredAvoidSymbols(options.avoidSymbols || [], now);

  for (const outcome of Array.isArray(outcomes) ? outcomes : []) {
    const pnl = outcome?.realizedPnlUsd;
    if (typeof pnl !== "number" || !Number.isFinite(pnl)) continue;

    const viewId =
      typeof outcome.viewId === "string" && outcome.viewId.trim()
        ? outcome.viewId.trim()
        : DEFAULT_VIEW_ID;
    const vs = viewStats[viewId] || { n: 0, sumPnlUsd: 0, expectancyUsd: 0 };
    vs.n += 1;
    vs.sumPnlUsd = roundUsd(vs.sumPnlUsd + pnl);
    vs.expectancyUsd = expectancyUsd(vs.n, vs.sumPnlUsd);
    viewStats[viewId] = vs;
    addCount(archetypeStats, outcome.archetype, pnl);
    addCount(exchangeStats, outcome.exchange, pnl);
    addCount(sectorStats, outcome.sector, pnl);
    addCount(industryStats, outcome.industry, pnl);
    const excess = outcome.excessReturnPct;
    if (excess != null && Number.isFinite(Number(excess))) {
      addExcess(alphaStats.byArchetype, outcome.archetype, excess);
      addExcess(alphaStats.byExitReason, outcome.exitReason, excess);
    }

    const codes = Array.isArray(outcome.reasonCodes) ? outcome.reasonCodes : [];
    for (const code of codes) {
      if (!POLICY_REASON_SET.has(code)) continue;
      const rule = rulesByCode.get(code) || {
        id: `skip:${code}`,
        if: { reasonCode: code },
        then: "skip",
        n: 0,
        sumPnlUsd: 0,
        expectancyUsd: 0,
        status: "watch",
        until: null,
        recentPnl: [],
      };
      rule.n += 1;
      rule.sumPnlUsd = roundUsd(rule.sumPnlUsd + pnl);
      rule.expectancyUsd = expectancyUsd(rule.n, rule.sumPnlUsd);
      if (rule.status === "live") {
        rule.recentPnl = [...rule.recentPnl, pnl].slice(-POLICY_RETIRE_WINDOW);
      }
      rulesByCode.set(code, rule);
    }

    if (pnl < 0) {
      avoidSymbols = addVerifiedLossAvoid(avoidSymbols, outcome.symbol || outcome.buydySymbol, now);
    }
  }

  const rules = [...rulesByCode.values()].map((rule) => {
    if (rule.status === "live" && rule.recentPnl.length >= POLICY_RETIRE_WINDOW) {
      const sum = rule.recentPnl.reduce((acc, n) => acc + n, 0);
      if (expectancyUsd(rule.recentPnl.length, sum) >= 0) {
        return { ...rule, status: "retired", recentPnl: [] };
      }
    }
    return rule;
  });

  let liveCount = rules.filter((rule) => rule.status === "live").length;
  const promote = rules
    .filter(
      (rule) => rule.status === "watch" && rule.n >= POLICY_PROMOTE_N && rule.expectancyUsd < 0
    )
    .sort((a, b) => a.expectancyUsd - b.expectancyUsd);
  for (const rule of promote) {
    if (liveCount >= POLICY_MAX_LIVE_RULES) break;
    rule.status = "live";
    rule.recentPnl = [];
    liveCount += 1;
  }

  return {
    policy: {
      rules,
      viewStats,
      archetypeStats,
      exchangeStats,
      sectorStats,
      industryStats,
      ...(Object.keys(alphaStats.byArchetype).length || Object.keys(alphaStats.byExitReason).length
        ? { alphaStats }
        : {}),
      nextViewId: pickNextViewId(viewStats),
    },
    avoidSymbols,
  };
}

/**
 * Code critic: accept only whitelist reason codes that already meet the promote bar.
 *
 * @param {{ reasonCode?: string }} proposal
 * @param {object} policy
 */
export function reviewPolicyProposal(proposal = {}, policy = {}) {
  const reasonCode = proposal?.reasonCode;
  if (!POLICY_REASON_SET.has(reasonCode)) {
    return { accepted: false, reason: "not_whitelisted" };
  }
  const normalized = normalizeTraderPolicy(policy);
  const rule = normalized.rules.find((row) => row.if.reasonCode === reasonCode);
  const meetsBar = Boolean(
    rule && rule.status !== "retired" && rule.n >= POLICY_PROMOTE_N && rule.expectancyUsd < 0
  );
  if (!meetsBar) {
    return { accepted: false, reason: "below_promote_bar" };
  }
  return { accepted: true, reason: "promote_bar" };
}

export function isPolicyCriticCycle(cycleCount) {
  const n = Number(cycleCount) || 0;
  return n > 0 && n % POLICY_CRITIC_CYCLE_INTERVAL === 0;
}

export function policyEntryReasons({
  symbol,
  checkReasons = [],
  policy,
  avoidSymbols = [],
  now = new Date(),
} = {}) {
  const extra = [];
  const key = String(symbol || "")
    .trim()
    .toUpperCase();
  const unexpired = pruneExpiredAvoidSymbols(avoidSymbols, now);
  if (key && unexpired.some((row) => row.symbol === key)) {
    extra.push("policy_avoid");
  }
  const liveCodes = new Set(
    (normalizeTraderPolicy(policy).rules || [])
      .filter((rule) => rule.status === "live")
      .map((rule) => rule.if.reasonCode)
  );
  if ((checkReasons || []).some((code) => liveCodes.has(code))) {
    extra.push("policy_rule");
  }
  return extra;
}

/**
 * Compact policy the hourly cycle actually consumes (prompt + tools + gates).
 *
 * @param {object} [memory]
 * @param {{ pinHeatmapView?: boolean, now?: Date }} [options]
 */
export function buildTraderCyclePolicy(memory = {}, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const policy = normalizeTraderPolicy(memory.policy);
  const liveRules = (policy.rules || [])
    .filter((rule) => rule.status === "live")
    .map((rule) => ({
      reasonCode: rule.if.reasonCode,
      then: "skip",
      n: rule.n,
      expectancyUsd: rule.expectancyUsd,
    }));
  return {
    nextViewId: policy.nextViewId || DEFAULT_VIEW_ID,
    liveRules,
    liveReasonCodes: liveRules.map((rule) => rule.reasonCode),
    avoidSymbols: pruneExpiredAvoidSymbols(memory.avoidSymbols || [], now),
    pinHeatmapView: options.pinHeatmapView === true,
    cycleCount: Number(memory.cycleCount) || 0,
  };
}

export function formatTraderCyclePolicyBlock(cyclePolicy) {
  const policy = cyclePolicy && typeof cyclePolicy === "object" ? cyclePolicy : {};
  const avoids = Array.isArray(policy.avoidSymbols) ? policy.avoidSymbols : [];
  const live = Array.isArray(policy.liveReasonCodes) ? policy.liveReasonCodes : [];
  const avoidLine =
    avoids.length > 0
      ? avoids.map((row) => `${row.symbol} until ${row.until || "n/a"}`).join("; ")
      : "(none)";
  const liveLine = live.length > 0 ? live.join(", ") : "(none yet)";
  const pin = policy.pinHeatmapView
    ? "pinned"
    : "suggestion only; filters with no viewId build your own view";
  return `POLICY (code-enforced this cycle — you cannot loosen risk, invent P&L, or BUY avoided names):
- heatmap viewId: ${policy.nextViewId || DEFAULT_VIEW_ID} (${pin})
- avoidSymbols (do not BUY): ${avoidLine}
- live skip reason codes: ${liveLine}
- lessons are notes only; they do not size or skip.`;
}

export function resolveHeatmapViewId({ requestedViewId, traderPolicy } = {}) {
  const policyView =
    typeof traderPolicy?.nextViewId === "string" && traderPolicy.nextViewId.trim()
      ? traderPolicy.nextViewId.trim()
      : DEFAULT_VIEW_ID;
  if (traderPolicy?.pinHeatmapView) return policyView;
  const requested = typeof requestedViewId === "string" ? requestedViewId.trim() : "";
  return requested || policyView;
}

export function filterAvoidedHeatmapCompanies(companies = [], avoidSymbols = [], now = new Date()) {
  const avoid = new Set(pruneExpiredAvoidSymbols(avoidSymbols, now).map((row) => row.symbol));
  const rows = Array.isArray(companies) ? companies : [];
  if (avoid.size === 0) {
    return { companies: rows, skippedAvoid: [] };
  }
  const skippedAvoid = [];
  const kept = [];
  for (const row of rows) {
    const symbol = String(row?.symbol || "")
      .trim()
      .toUpperCase();
    if (symbol && avoid.has(symbol)) {
      skippedAvoid.push(symbol);
    } else {
      kept.push(row);
    }
  }
  return { companies: kept, skippedAvoid };
}
