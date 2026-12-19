import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  bookStanding,
  currentWindow,
  inWindow,
  modeWindows,
  readBookIntegrity,
  refusalTally,
  renderBoard,
  renderTransactions,
  rowMode,
  splitCards,
} from "@buydy/app-agent-web";
import { accountFigures, bookSource } from "../../src/accountSource.js";
import { readBook, writeBook } from "../../src/picksFile.js";
import {
  readTransactions,
  recordBrokerTransaction,
  upsertTransaction,
} from "../../src/transactionsFile.js";
import { pickAuditFields } from "../../src/audit/auditEvent.js";

const start = (timestamp, brokerKind, extra = {}) => ({
  kind: "cycle_start",
  timestamp,
  brokerKind,
  ...extra,
});

// The 2026-12-09/10 switches: IBKR paper (dev), the simulated ledger (prod), then the real account.
const RECORDS = [
  start("2026-12-09T22:00:00Z", "ibkr-paper"),
  start("2026-12-10T02:20:19Z", "paper-local"),
  start("2026-12-10T04:37:43Z", "paper-local"),
  start("2026-12-10T05:11:52Z", "ibkr-live", {
    accountId: "U30637441",
    realMoney: true,
    liveArmed: true,
    liveGateReasons: [],
    ibkrReady: true,
    allowOrderPlacement: true,
  }),
];

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "trace-account-"));
}

describe("trace: one book per mode and account", () => {
  it("cuts the log into mode windows at each broker switch", () => {
    const windows = modeWindows(RECORDS);
    assert.deepEqual(
      windows.map((w) => [w.brokerKind, w.from, w.to]),
      [
        ["ibkr-paper", "2026-12-09T22:00:00Z", "2026-12-10T02:20:19Z"],
        ["paper-local", "2026-12-10T02:20:19Z", "2026-12-10T05:11:52Z"],
        ["ibkr-live", "2026-12-10T05:11:52Z", null],
      ],
    );
    assert.equal(currentWindow(RECORDS).accountId, "U30637441");
  });

  it("places a stamped row by its stamp and an unstamped row by its time", () => {
    const live = currentWindow(RECORDS);
    assert.equal(inWindow({ at: "2026-12-09T23:00:09Z" }, live), false);
    assert.equal(inWindow({ at: "2026-12-10T05:20:00Z" }, live), true);
    assert.equal(
      inWindow(
        {
          at: "2026-12-10T05:20:00Z",
          brokerMode: "ibkr-paper",
          accountId: "DU1",
        },
        live,
      ),
      false,
    );
    assert.equal(
      rowMode({ at: "2026-12-09T23:00:09Z" }, modeWindows(RECORDS)),
      "ibkr-paper",
    );
    assert.equal(
      rowMode({ at: "2026-11-19T10:00:00Z" }, modeWindows(RECORDS)),
      null,
    );
  });

  it("keeps earlier passes of other books apart from this account's", () => {
    const cards = [
      { brokerKind: "ibkr-live", startedAt: "2026-12-10T05:11:52Z" },
      { brokerKind: "paper-local", startedAt: "2026-12-10T04:37:43Z" },
      { brokerKind: "ibkr-paper", startedAt: "2026-12-09T22:00:00Z" },
    ];
    const { current, other } = splitCards(cards, currentWindow(RECORDS));
    assert.equal(current.length, 1);
    assert.equal(other.length, 2);
  });

  it("hides a book written on another mode and says where it came from", () => {
    const live = currentWindow(RECORDS);
    const paperBook = {
      updatedAt: "2026-12-10T05:11:00Z",
      source: { brokerMode: "paper-local", accountId: "paper-local" },
    };
    const standing = bookStanding(paperBook, live);
    assert.equal(standing.ok, false);
    assert.match(standing.words, /from simulated/);
    assert.equal(
      bookStanding({ updatedAt: "2026-12-10T05:00:00Z" }, live).ok,
      false,
    );
    const liveBook = {
      updatedAt: "2026-12-10T05:15:00Z",
      source: { brokerMode: "ibkr-live", accountId: "U30637441" },
    };
    assert.equal(bookStanding(liveBook, live).ok, true);
  });

  it("tallies what was not sent in this window only", () => {
    const records = [
      ...RECORDS,
      {
        kind: "open_market_sell",
        timestamp: "2026-12-10T02:30:00Z",
        reason: "placement_disabled",
      },
      {
        kind: "open_market_buy",
        timestamp: "2026-12-10T05:30:00Z",
        reason: "ibkr_venue_refused",
        venueReason: "ibkr_no_trading_permission",
      },
      {
        kind: "open_market_buy",
        timestamp: "2026-12-10T05:31:00Z",
        reason: "no_open_market",
      },
    ];
    assert.deepEqual(refusalTally(records, currentWindow(records)), [
      ["ibkr_venue_refused:ibkr_no_trading_permission", 1],
    ]);
  });

  it("the blotter lists orders, and names another book's fill in the row", () => {
    const dir = tmp();
    fs.writeFileSync(
      path.join(dir, "transactions.json"),
      JSON.stringify([
        {
          id: "a",
          at: "2026-12-09T23:00:09Z",
          side: "SELL",
          symbol: "ALD.AU",
          qty: 195,
          status: "filled",
        },
      ]),
    );
    const html = renderTransactions(dir, {
      records: RECORDS,
      window: currentWindow(RECORDS),
    });
    assert.doesNotMatch(html, /<details/);
    assert.doesNotMatch(html, /another book/);
    assert.match(html, /ALD\.AU/);
    assert.match(html, /\(IBKR paper\)/);
  });

  it("renders null price/stop as em-dash rather than 0 and names specific IBKR lot refusal causes", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "transactions.json"), "[]");
    const row = recordBrokerTransaction(
      {
        symbol: "6121.TWO",
        placed: false,
        reason: "lot_size_unknown",
        reasons: ["ibkr_contract_no_match"],
        requestedShares: 18,
        at: "2026-12-10T05:30:00Z",
      },
      dir,
    );
    assert.equal(row.qty, 18);
    assert.equal(row.price, null);
    assert.equal(row.stop, null);
    assert.equal(row.reason, "ibkr_contract_no_match");

    const html = renderTransactions(dir, {
      records: RECORDS,
      window: currentWindow(RECORDS),
    });
    assert.match(html, /6121\.TWO/);
    assert.match(html, />18</);
    assert.match(html, />—</);
    assert.doesNotMatch(html, />0</);
    assert.match(html, /No IBKR contract/);
    assert.match(html, /class="hint"/);
    assert.match(html, /data-hint="[^"]*not a permission or regulatory block/);
  });

  it("book-integrity counts skip resolved rows", () => {
    const dir = tmp();
    fs.writeFileSync(
      path.join(dir, "book-integrity.json"),
      JSON.stringify({
        updatedAt: "2026-12-10T05:12:00Z",
        rows: [
          { severity: "warn", resolvedAt: "2026-12-10T05:12:00Z" },
          { severity: "critical", resolvedAt: null },
        ],
      }),
    );
    assert.deepEqual(readBookIntegrity(dir), {
      at: "2026-12-10T05:12:00Z",
      critical: 1,
      warn: 0,
    });
  });
});

describe("files carry the book they were written on", () => {
  it("the cycle_start audit row keeps accountId (the field list drops unknown keys)", () => {
    const row = pickAuditFields("cycle_start", {
      brokerKind: "ibkr-live",
      accountId: "U30637441",
    });
    assert.equal(row.accountId, "U30637441");
  });

  const LIVE_ENV = {
    AGENT_BROKER_MODE: "ibkr-live",
    IBKR_ACCOUNT_ID: "u30637441",
  };

  it("bookSource names the account for IBKR and the mode for the ledger", () => {
    assert.deepEqual(bookSource(LIVE_ENV), {
      brokerMode: "ibkr-live",
      accountId: "U30637441",
      realMoney: true,
    });
    assert.equal(
      bookSource({ AGENT_BROKER_MODE: "paper-local" }).accountId,
      "paper-local",
    );
    assert.equal(accountFigures(null), null);
  });

  it("book.json keeps the account figures only for the same account", () => {
    const dir = tmp();
    const saved = { ...process.env };
    try {
      Object.assign(process.env, LIVE_ENV);
      writeBook(
        {
          account: accountFigures({
            accountId: "U30637441",
            cash: 3037,
            netLiquidationUsd: 3037,
            currency: "USD",
          }),
        },
        dir,
      );
      writeBook({ positions: [] }, dir);
      assert.equal(readBook(dir).account.netLiquidationUsd, 3037);
      writeBook({ account: { accountId: "DU123", cash: 1e6 } }, dir);
      assert.equal(readBook(dir).account.accountId, "U30637441");
      assert.equal(readBook(dir).source.brokerMode, "ibkr-live");
    } finally {
      process.env = saved;
    }
  });

  it("a transaction is stamped with the book it was sent on and keeps it", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, "transactions.json"), "[]");
    const saved = { ...process.env };
    try {
      Object.assign(process.env, LIVE_ENV);
      upsertTransaction(
        { id: "x", at: "2026-12-10T05:30:00Z", status: "working" },
        dir,
      );
      process.env.AGENT_BROKER_MODE = "paper-local";
      upsertTransaction(
        { id: "x", at: "2026-12-10T05:30:00Z", status: "filled" },
        dir,
      );
      const [row] = readTransactions(dir);
      assert.equal(row.status, "filled");
      assert.equal(row.brokerMode, "ibkr-live");
      assert.equal(row.accountId, "U30637441");
    } finally {
      process.env = saved;
    }
  });
});

describe("stocks plan columns", () => {
  it("ranks by conviction and headlines the buy bar, with the duel inside seat entry", () => {
    const html = renderBoard(
      [],
      {
        opportunities: [
          {
            symbol: "CI9.F",
            type: "stock",
            conviction: 93.7,
            dcfQuality: "HIGH",
            upsidePct: 4.33,
            cashQuality: { quality: "HIGH", cashRoe: 0.2, cfoToNetIncome: 2, fcfConversion: 1.5 },
            reason: "CI9.F beats weakest seat KUI.F 1-0. ValuationDCF_Upside sector percentile: 0.99 vs 0.83.",
            compared: [
              {
                metric: "ValuationDCF_Upside",
                level: "sector",
                candidatePct: 0.99,
                boardPct: 0.83,
                result: "win",
              },
              {
                metric: "PriceToEarningsCurrent",
                level: "sector",
                candidatePct: 0.17,
                boardPct: 0.07,
                result: "EVEN_ROUND",
              },
            ],
          },
          {
            symbol: "5UM.F",
            type: "stock",
            conviction: 95.6,
            dcfQuality: "HIGH",
            upsidePct: 4.29,
            cashQuality: { quality: "HIGH", cashRoe: 0.23, cfoToNetIncome: 2.6, fcfConversion: 2.17 },
            reason: "5UM.F takes the seat from 282330.KO because that exchange is closed.",
            averageDailyDollarVolume20Usd: 14_200_000,
            sharedRounds: 18,
            signs: { "sector:EBITMarginChange1Y": 0.38 },
            compared: [],
          },
        ],
      },
      null
    );
    assert.match(html, />Candidate</);
    assert.match(html, />Thesis &amp; edge</);
    assert.match(html, />Status &amp; gate</);
    assert.match(html, /Conviction 95\.6 · DCF \+429%/);
    assert.match(html, /Cash HIGH/);
    assert.match(html, /ADV \$14\.2M/);
    assert.match(html, /Conviction 93\.7 · DCF \+433%/);
    assert.match(html, /<summary>Seat audit: bumped 282330\.KO<\/summary>/);
    assert.match(html, /takes the seat from 282330\.KO because that exchange is closed/);
    assert.match(html, /Weakest percentile: EBITMarginChange1Y \(38th\)/);
    assert.match(html, /Shared rounds: 18/);
    assert.match(html, /Duel: 1–0 vs KUI\.F/);
    assert.match(html, /beats weakest seat KUI\.F 1-0/);
    assert.equal(html.includes("No comparison yet"), false);
    assert.equal(html.includes("No sell order for"), false);
    assert.ok(html.indexOf("5UM.F") < html.indexOf("CI9.F"));
    assert.match(html, /<li class="good">/);
    assert.match(html, /<li class="even">/);
  });
});
