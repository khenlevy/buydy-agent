# Index quote metadata & ETF URLs

## Files

| File                       | Role                                                                                                                                                                                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `indexQuotesMetadata.json` | **Runtime source of truth** — per EODHD `sourceSymbol`: `shortDescription`, `country`, `continent`, `exchange`, `exchangeName`, `timezone`, `marketCode`, index `googleFinanceUrl`, and `etfProxies[]` with `name`, `symbol`, `yahooSymbol`, `googleFinanceUrl`. |
| `indexEtfProxies.json`     | **Build input only** — legacy flat ETF lists used by the generator script.                                                                                                                                                                                       |
| `indexEtfProxies.js`       | Loads `indexQuotesMetadata.json`; exports `getIndexQuoteMetadata`, `getIndexEtfProxies`, etc.                                                                                                                                                                    |

## Regenerating metadata

After editing `trackedIndexRegistry.js` or `indexEtfProxies.json` ETF lists:

```bash
node scripts/build-index-quotes-metadata.mjs
```

Then hand-check **Google Finance** URLs in `indexQuotesMetadata.json` — Google’s `SYMBOL:EXCHANGE` slugs are **not** 1:1 with EODHD or Yahoo (see project examples: [CSI 300 `000300:SHA`](https://www.google.com/finance/beta/quote/000300:SHA?hl=en), [OMX30 `OMXS30:INDEXNASDAQ`](https://www.google.com/finance/beta/quote/OMXS30:INDEXNASDAQ?hl=en), [All Ords `XAT:INDEXASX`](https://www.google.com/finance/beta/quote/XAT:INDEXASX?hl=en)).

## API fields (indexes payload)

- `shortDescription`, `country`, `continent`, `quoteExchange`, `quoteExchangeName`, `quoteTimezone`, `googleFinanceUrl`
- Each `etfProxies[]` item: `yahooUrl`, `googleFinanceUrl` (plus `name`, `symbol`, `yahooSymbol`)
