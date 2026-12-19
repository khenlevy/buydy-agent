# @buydy/iso-opening-hours

Isomorphic exchange session engine: timezone-aware open/closed status with **holidays**, **early close**, **lunch breaks**, and **minute-precise** cash sessions.

## Why `iso`, not `cl` or `se`

| Layer | Role |
|-------|------|
| **`iso-opening-hours`** | Pure clock + calendars + EODHD mappers — runs in web, API, scanner |
| **`cl-*`** | Presentation (chips, filters); calls `getItemMarketSessionStatus` |
| **`se-eodhd`** | Fetches `/v2/exchange-details`; maps via `mapEodhdExchangeDetails` |

## Features

- Minute-accurate sessions (`09:30–16:00`, not whole hours only)
- Weekday calendars (`Mon–Fri` or custom)
- **Official / bank holidays** (full-day closed)
- **Early close days** (shortened session, e.g. 13:00)
- **Lunch breaks** (e.g. Hong Kong, Tokyo)
- DST-safe via `Intl` local parts
- Bundled **holiday calendars**: US (2024–2028) and other exchanges (2026-12-24 to 2027, gaps listed in `internationalHolidays.js`); extend them every December from the exchanges' releases + catalog overrides for index markets
- EODHD v1/v2 exchange-details mappers

## Primary API

```javascript
import {
  resolveSession,
  getSessionStatus,
  getItemMarketSessionStatus,
  mapEodhdExchangeDetails,
} from '@buydy/iso-opening-hours';

const session = resolveSession({
  timezone: 'America/New_York',
  marketCode: 'US',
  exchangeCode: 'INDX',
  workingHours: { open: 9, close: 16 }, // legacy fallback
});

const { isOpen, message, reason, holidayName } = getSessionStatus(session);

// Indexes row helper
getItemMarketSessionStatus({ timezone, workingHours, marketCode, exchangeCode });
```

Legacy `(timezone, workingHours)` call sites still work via `getMarketStatus` — they auto-resolve bundled holidays when `marketCode` / `exchangeCode` is passed.

## Testing

```bash
yarn workspace @buydy/iso-opening-hours test
```

## Not modeled yet

- Pre-market / after-hours sessions (data can be mapped from EODHD but not used for open/closed chips)
- Holidays for every exchange (extend `BUNDLED_EXCHANGE_HOLIDAYS` or pass `session` from EODHD sync)
- Half-day rules beyond EODHD `EarlyClose`

## Related

- `se-eodhd` → `fetchExchangeSession(searchApi, 'US')`
- `cl-indexes` → `src/utils/marketSession.js`
