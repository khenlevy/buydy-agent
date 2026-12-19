# @buydy/iso-opening-hours

The exchange clock: is a market open right now, and when does it open or close. Pure code with no I/O, used by the dashboard chips, the API, and the Mac trading agent (`se-agent` `sessions/exchangeSessions.js`, `app-agent-cron`), which uses it to decide which exchanges it may trade.

## Owns

- Session math: minute-precise open and close, lunch breaks, early closes, holidays, DST through `Intl` (`sessionClock.js`, `calendar.js`, `zonedTime.js`).
- The catalog (`src/catalog/`): `STOCK_EXCHANGE_SESSION_DEFS` maps a symbol suffix (`AAPL.US` → `US`) to hours for about 30 exchanges, `INDEX_MARKET_SESSION_OVERRIDES` covers index markets, `US_EXCHANGE_HOLIDAYS` holds the NYSE calendar and `internationalHolidays.js` the others.
- Regular short days by weekday (`weekdayClose`, Tel Aviv Friday). Hours for Tokyo, Shanghai/Shenzhen, Singapore and Tel Aviv were checked against each exchange's own schedule on 2026-12-11 (sources in `stockExchangeSessions.js`); change a market's hours only from its exchange's published schedule.
- EODHD exchange-details mappers (`eodhdMapper.js`). Nothing calls `se-eodhd` `fetchExchangeSession` today, so live EODHD holidays never reach the clock.

## Rules

1. **Holidays outside the US run from 2026-12-24 to the end of 2027, with gaps.** The header of `internationalHolidays.js` names the sources and the days still missing (China and Korea in 2027 above all); those read as trading days. Add a date only from the exchange's published calendar.
2. **Every calendar is a dated list and must be extended every December.** NYSE publishes three years ahead in a December press release (ICE investor relations). Copy dates from that release, not from memory: observed days move (July 4 on a Saturday closes Friday July 3; New Year's Day on a Saturday is not observed at all). An early close is `type: 'earlyClose'` with `close: { hour: 13, minute: 0 }`.
3. **Resolve through `resolveSession*`, then ask `getSessionStatus`.** `resolveSession` merges the explicit session, bundled holidays and catalog overrides. Building a session by hand skips the holidays.
4. **The `*Legacy` functions in `zonedTime.js` ignore holidays** (whole hours, weekdays only). They exist for old `(timezone, workingHours)` callers. New code uses `sessionClock.js`.
5. **Keep it isomorphic.** No `process`, `Buffer`, `fs` or Node-only imports; ESLint runs this package with browser rules.

## Gotchas

- `resolveSessionFromSymbol` gives an unknown suffix 09:00 to 16:00 UTC on weekdays, with no holidays. The agent marks such exchanges as not known (`lookupStockExchangeSession` is null); keep that distinction.
- Sessions are cached per suffix for the life of the process. That is safe only because the catalog is static.
- `getLocalTime` returns `--:--` for an invalid timezone instead of throwing.

## Verify

- Run `yarn workspace @buydy/iso-opening-hours test:unit`.
- After a catalog change, also run `yarn workspace @buydy/se-agent test:unit`, because the agent's session prompt is built from it.

<!-- ai-context:package-facts:start (generated, do not edit) -->
## Facts

- **Kind:** shared package (server and browser), `packages/iso/iso-opening-hours`. Test: `yarn workspace @buydy/iso-opening-hours test:unit`.
- **Depends on:** none.
- **Used by:** app-agent-cron, app-agent-web, app-stocks-api, app-stocks-web, cl-indexes, iso-business-types, se-agent, se-eodhd. A change here also runs their tests in pre-push (33 workspaces in all).
- **Mongo collections named in src:** none.
- **Env vars read:** none.
- Static scan; whole graph in [WORKSPACE_MAP](../../../docs/generated/WORKSPACE_MAP.md).
<!-- ai-context:package-facts:end -->
