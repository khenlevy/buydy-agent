import { EODHD_CALL_PRIORITY } from './eodhdCallPlan.js';

/**
 * The stocks cycle, in order. Every non-skipped job declares its EODHD call lanes (`eodhd`):
 * see eodhdCallPlan.js. A new job must declare its priority and a cost estimate per run.
 */
const STOCKS_CYCLE_WORKFLOW = Object.freeze([
  {
    name: 'syncExchangesAndSymbols',
    eodhd: {
      lanes: [
        {
          lane: 'exchanges',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 100,
        },
      ],
    },
    functionName: 'syncAllExchangesAndSymbols',
  },
  {
    name: 'syncIndexes',
    eodhd: {
      lanes: [
        {
          lane: 'indexes',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 100,
        },
      ],
    },
    functionName: 'syncIndexes',
  },
  {
    name: 'syncEtfCatalogFromExchangeSymbols',
    eodhd: {
      lanes: [
        {
          lane: 'etfCatalog',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncEtfCatalogFromExchangeSymbols',
  },
  {
    name: 'syncEtfCatalogFundamentals',
    eodhd: {
      lanes: [
        {
          lane: 'etfFundamentals',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 4500,
        },
      ],
    },
    functionName: 'syncEtfCatalogFundamentals',
  },
  {
    name: 'syncEtfCatalogPriceMetrics',
    eodhd: {
      lanes: [
        {
          lane: 'etfPrices',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 6500,
        },
      ],
    },
    functionName: 'syncEtfCatalogPriceMetrics',
  },
  {
    name: 'syncEtfCatalogDerivedMetrics',
    eodhd: {
      lanes: [
        {
          lane: 'etfDerived',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncEtfCatalogDerivedMetrics',
  },
  {
    name: 'syncEtfMetricBank',
    eodhd: {
      lanes: [
        {
          lane: 'etfMetricBank',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 6500,
        },
      ],
    },
    functionName: 'syncEtfMetricBank',
  },
  {
    name: 'syncEtfLabelPercentiles',
    eodhd: {
      lanes: [
        {
          lane: 'etfPercentiles',
          priority: EODHD_CALL_PRIORITY.ETF,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncEtfLabelPercentiles',
  },
  {
    name: 'syncFundamentalsLargeCap',
    eodhd: {
      lanes: [
        {
          lane: 'fundamentalsRefresh',
          priority: EODHD_CALL_PRIORITY.FUNDAMENTALS_REFRESH,
          estimatedCallsPerRun: 20000,
          elastic: true,
        },
        {
          lane: 'fundamentalsDiscovery',
          priority: EODHD_CALL_PRIORITY.DISCOVERY,
          estimatedCallsPerRun: 10000,
          elastic: true,
        },
      ],
    },
    functionName: 'syncFundamentalsLargeCap',
  },
  {
    name: 'findAndMarkLargeCapStocks',
    eodhd: {
      lanes: [
        {
          lane: 'largeCapMarking',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 100,
        },
      ],
    },
    functionName: 'findAndMarkLargeCapStocks',
  },
  {
    name: 'syncDividendsLargeCap',
    eodhd: {
      lanes: [
        {
          lane: 'dividends',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 10000,
        },
      ],
    },
    functionName: 'syncDividendsLargeCap',
  },
  {
    name: 'syncDisclosureFundamentals',
    eodhd: {
      lanes: [
        {
          lane: 'disclosureOverlay',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncDisclosureFundamentals',
  },
  {
    name: 'syncTechnicalsLargeCap',
    functionName: 'syncTechnicalsLargeCap',
    // Nineteen indicator calls per name stuck this job. ATR is written from daily bars in the price job.
    skipped: true,
  },
  {
    name: 'syncMetricsLargeCap',
    eodhd: {
      lanes: [
        {
          lane: 'metrics',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 6000,
        },
      ],
    },
    functionName: 'syncMetricsLargeCap',
  },
  {
    name: 'syncMetricsValuationLargeCap',
    eodhd: {
      lanes: [
        {
          lane: 'valuation',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 20000,
        },
      ],
    },
    functionName: 'syncMetricsValuationLargeCap',
  },
  {
    name: 'syncPricePerformanceLargeCap',
    eodhd: {
      lanes: [
        {
          lane: 'pricePerformance',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 18500,
        },
      ],
    },
    functionName: 'syncPricePerformanceLargeCap',
  },
  {
    name: 'syncSectorPercentiles',
    eodhd: {
      lanes: [
        {
          lane: 'sectorPercentiles',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncSectorPercentiles',
    // Sequential (no parallelGroup) - reduces RAM on 2GB droplet
  },
  {
    name: 'syncIndustryPercentiles',
    eodhd: {
      lanes: [
        {
          lane: 'industryPercentiles',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncIndustryPercentiles',
    // Sequential (no parallelGroup) - reduces RAM on 2GB droplet
  },
  {
    // Reads the ranks jobs 17 and 18 just wrote; must stay after them.
    name: 'syncMetricsSnapshots',
    eodhd: {
      lanes: [
        {
          lane: 'metricsSnapshots',
          priority: EODHD_CALL_PRIORITY.CORE,
          estimatedCallsPerRun: 0,
        },
      ],
    },
    functionName: 'syncMetricsSnapshots',
  },
]);

export function getStocksCycleWorkflow() {
  return STOCKS_CYCLE_WORKFLOW.map((job) => ({ ...job }));
}
