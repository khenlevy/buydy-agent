/* eslint-env node */
/**
 * Read-only dry run of the holding shadow on the live book and bank.
 *
 *   node apps/app-agent-cron/src/holdingShadow/dryRun.js
 *
 * Reads `book.json` and `picks.json` from the profile's log dir, the open theses from the journal,
 * and stored company data over the existing tunnel. It never builds a broker, never places or
 * cancels an order, and never writes the log dir or Mongo: the shadow state lives in memory.
 * Venue hours are shown as they are now and, for the rotation check, as if every venue were open.
 */
import fs from "node:fs";
import path from "node:path";
import {
  agentTraderLogDir,
  bankRanks,
  clampTradePlan,
  evaluateHoldingHealth,
  extractStoredCompanyPrice,
  loadCompaniesFromDeepDive,
  resolveRiskLimitsFromEnv,
  symbolExchangeSession,
  tradePlanGap,
  tradePlanInput,
} from "@buydy/se-agent";
import { hydrateAgentConfigEnv, ensureAgentSshTunnel } from "../security/ensureAgentSshTunnel.js";
import { createCycleDataProvider } from "../cycle/cycleBroker.js";
import { loadHoldingThesis } from "../runTraderPass.js";
import { recordHoldingCheck, recordRotationCheck } from "./holdingShadow.js";

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function upper(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function fmt(value, places = 1) {
  return value == null || !Number.isFinite(Number(value)) ? "-" : Number(value).toFixed(places);
}

function pad(text, width) {
  const s = String(text ?? "-");
  return s.length >= width ? s.slice(0, width) : s + " ".repeat(width - s.length);
}

function companyMap(companies) {
  const map = new Map();
  for (const company of companies) {
    const symbol = upper(company?.symbol || company?.company?.symbol);
    if (symbol) map.set(symbol, company);
  }
  return map;
}

function candidateReadings(company, row) {
  const price = extractStoredCompanyPrice(company);
  const planInput = tradePlanInput({ company, row, ...price });
  const plan = clampTradePlan(planInput);
  const metrics = company?.metrics || {};
  return {
    price: price.limitPrice ?? null,
    entryPrice: price.limitPrice ?? null,
    stop: plan?.stopPrice ?? null,
    target: plan?.targetPrice ?? null,
    atr: planInput.atr14 ?? null,
    upside: row?.upsidePct ?? null,
    priceChange1M: metrics.PriceChange1M ?? null,
    priceChange3M: metrics.PriceChange3M ?? null,
    daysHeld: 0,
  };
}

/** Why a candidate has no trade plan: the gap, the plan inputs, and the raw stored readings. */
function planGapLine(company, row) {
  const price = extractStoredCompanyPrice(company);
  const planInput = tradePlanInput({ company, row, ...price });
  if (clampTradePlan(planInput)) return null;
  const technicals = company?.technicals || {};
  return JSON.stringify({
    planGap: tradePlanGap(planInput),
    entry: planInput.entryPrice ?? null,
    atr14: planInput.atr14 ?? null,
    fair: planInput.dcfFairValue ?? null,
    rawAtr14: technicals.atr14 ?? null,
    raw50DayMA: technicals["50DayMA"] ?? null,
    priceCurrency: price.priceCurrency ?? null,
    fxToUsd: price.fxToUsd ?? null,
    nativeLimitPrice: price.nativeLimitPrice ?? null,
  });
}

async function main() {
  hydrateAgentConfigEnv(process.env);
  const env = process.env;
  const settings = resolveRiskLimitsFromEnv(env).strategy;
  const logDir = agentTraderLogDir();
  const now = new Date();
  const book = readJson(path.join(logDir, "book.json"), {});
  const picks = readJson(path.join(logDir, "picks.json"), {});
  const positions = (book.positions || []).filter((p) => Number(p?.qty ?? p?.quantity) > 0);
  const bank = Array.isArray(picks.opportunities) ? picks.opportunities : [];
  const ranks = bankRanks(bank);
  const held = new Set(positions.map((p) => upper(p.symbol)));
  const buyZone = Number(settings.buyZone) || 8;
  const seats = bank.filter((row) => {
    const rank = ranks.get(upper(row.symbol));
    return rank != null && rank <= buyZone && !held.has(upper(row.symbol));
  });

  process.stdout.write(
    `Log dir ${logDir}\nBook ${book.updatedAt || "?"}: ${positions.length} positions. ` +
      `Bank ${picks.updatedAt || "?"}: ${bank.length} rows, ${seats.length} buyable seats not held.\n\n`
  );

  const tunnel = ensureAgentSshTunnel({ env });
  const provider = createCycleDataProvider({}, env, tunnel);
  const symbols = [...held, ...seats.map((row) => upper(row.symbol))];
  const companies = companyMap(await loadCompaniesFromDeepDive(provider, symbols));

  const shadow = { holdings: {}, entries: [], summary: {} };
  const rows = [];
  for (const position of positions) {
    const symbol = upper(position.symbol);
    let thesis = null;
    try {
      thesis = await loadHoldingThesis(symbol);
    } catch (err) {
      thesis = null;
      process.stdout.write(`  ${symbol}: thesis read failed (${err?.message || err})\n`);
    }
    const health = evaluateHoldingHealth({
      position: { ...position, symbol, quantity: position.qty ?? position.quantity },
      company: companies.get(symbol) || null,
      thesis,
      openOrders: [],
      now,
    });
    const sellRes = {
      symbol,
      action: health.action,
      placed: false,
      reasons: health.reasons,
      readings: health.readings,
    };
    const out = recordHoldingCheck(shadow, sellRes, { settings, now, modes: { trail: true } });
    rows.push({ symbol, health, out, open: symbolExchangeSession(symbol, now).isOpen === true });
  }

  rows.sort((a, b) => (a.out?.edge?.edgePct ?? 99) - (b.out?.edge?.edgePct ?? 99));
  process.stdout.write(
    "HOLDINGS (weakest forward edge first; edge = expected % over ~20 trading days)\n"
  );
  process.stdout.write(
    `${pad("symbol", 12)}${pad("agent", 6)}${pad("gain%", 7)}${pad("edge%", 7)}${pad("trend", 7)}` +
      `${pad("held", 5)}${pad("stop%", 7)}${pad("room%", 7)}${pad("stag", 5)}${pad("trail", 11)}${pad("open", 5)}reasons / gap\n`
  );
  for (const { symbol, health, out, open } of rows) {
    const e = out?.edge || {};
    process.stdout.write(
      `${pad(symbol, 12)}${pad(health.action, 6)}${pad(fmt(e.gainPct), 7)}${pad(fmt(e.edgePct, 2), 7)}` +
        `${pad(fmt(e.trend, 2), 7)}${pad(e.heldTradingDays ?? "-", 5)}${pad(fmt(e.riskPct), 7)}` +
        `${pad(fmt(e.roomPct), 7)}${pad(e.stagnant ? "yes" : "", 5)}${pad(out?.trail?.verdict, 11)}` +
        `${pad(open ? "yes" : "", 5)}${(health.reasons || []).join(",")}${e.gap ? ` gap=${e.gap}` : ""}\n`
    );
  }

  process.stdout.write("\nBANK SEATS (as if refused for a full book)\n");
  for (const row of seats) {
    const symbol = upper(row.symbol);
    const company = companies.get(symbol);
    if (!company) {
      process.stdout.write(`  ${symbol}: no stored company data\n`);
      continue;
    }
    const buyRes = {
      symbol,
      placed: false,
      reason: "max_open_positions_exceeded",
      bankRank: ranks.get(symbol) ?? null,
      readings: candidateReadings(company, row),
    };
    const asNow = recordRotationCheck(structuredClone(shadow), buyRes, { settings, now, ranks });
    const allOpen = recordRotationCheck(structuredClone(shadow), buyRes, {
      settings,
      now,
      ranks,
      isOpen: () => true,
    });
    const e = asNow?.candidateEdge || {};
    const say = (v) =>
      v?.action === "ROTATE"
        ? `ROTATE out ${v.out} (gap ${fmt(v.gapPts, 2)} >= ${fmt(v.hurdlePts, 2)})`
        : `KEEP ${v?.reason}${v?.out ? ` (weakest ${v.out}, gap ${fmt(v.gapPts, 2)} < ${fmt(v.hurdlePts, 2)})` : ""}${v?.blocked ? ` blocked=${JSON.stringify(v.blocked)}` : ""}`;
    process.stdout.write(
      `  #${buyRes.bankRank} ${symbol}: edge ${fmt(e.edgePct, 2)} (trend ${fmt(e.trend, 2)}, room ${fmt(e.roomPct)}%, stop ${fmt(e.riskPct)}%${e.gap ? `, gap=${e.gap}` : ""})\n` +
        `      venues as now: ${say(asNow)}\n      every venue open: ${say(allOpen)}\n`
    );
    const planGap = planGapLine(company, row);
    if (planGap) process.stdout.write(`      no trade plan: ${planGap}\n`);
  }
  process.stdout.write(
    "\nDry run only: no broker, no orders, nothing written to the log dir or Mongo.\n"
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`holding shadow dry run failed: ${err?.stack || err}\n`);
    process.exit(1);
  });
