/**
 * Job Configuration Constants
 *
 * Centralized configuration for job settings to ensure consistency
 * across all jobs in the system.
 *
 * EODHD response caching is HTTP-level only (`@buydy/se-eodhd` axios adapter).
 * Jobs use `maxAgeDays` for Mongo freshness skips — not API response caching.
 */

/**
 * Default data retention settings for jobs
 */
export const JOB_CONFIG = {
  // Data retention period (how long to keep data before considering it stale)
  MAX_AGE_DAYS: 7,

  // Rate limiting settings
  RATE_LIMITS: {
    // Conservative rate limiting for most jobs
    CONSERVATIVE: 200,
    // Higher rate limiting for exchange/symbol jobs (less sensitive data)
    HIGH: 1000,
  },

  // Chunk processing settings
  CHUNK_SIZE: 10,

  // Dividend history settings
  DIVIDEND_HISTORY_YEARS: 10,

  // Large cap threshold
  LARGE_CAP_THRESHOLD: 1000000000, // $1B in dollars
};

/**
 * Get max age cutoff date
 * @param {number} maxAgeDays - Maximum age in days
 * @returns {Date} Cutoff date
 */
export function getMaxAgeCutoff(maxAgeDays = JOB_CONFIG.MAX_AGE_DAYS) {
  return new Date(Date.now() - maxAgeDays * 24 * 60 * 60 * 1000);
}

/**
 * Get job-specific configuration
 * @param {string} jobType - Type of job ('fundamentals', 'exchanges', 'technicals', 'dividends')
 * @returns {Object} Job-specific configuration
 */
export function getJobConfig(jobType) {
  const baseConfig = {
    maxAgeDays: JOB_CONFIG.MAX_AGE_DAYS,
    chunkSize: JOB_CONFIG.CHUNK_SIZE,
  };

  switch (jobType) {
    case 'exchanges':
      return {
        ...baseConfig,
        maxCallsPerMin: JOB_CONFIG.RATE_LIMITS.HIGH,
      };
    case 'fundamentals':
    case 'technicals':
    case 'dividends':
    case 'metrics':
      return {
        ...baseConfig,
        maxCallsPerMin: JOB_CONFIG.RATE_LIMITS.CONSERVATIVE,
      };
    case 'price-performance':
      return {
        ...baseConfig,
        maxAgeDays: Math.min(7, JOB_CONFIG.MAX_AGE_DAYS),
        maxCallsPerMin: JOB_CONFIG.RATE_LIMITS.CONSERVATIVE,
      };
    case 'indexes':
      return {
        ...baseConfig,
        maxAgeDays: Math.min(1, JOB_CONFIG.MAX_AGE_DAYS),
        maxCallsPerMin: JOB_CONFIG.RATE_LIMITS.CONSERVATIVE,
      };
    case 'etf-fundamentals':
    case 'etf-price-metrics':
    case 'etf-derived-metrics':
    case 'etf-metric-bank':
    case 'etf-label-percentiles':
      return {
        ...baseConfig,
        maxAgeDays: Math.min(7, JOB_CONFIG.MAX_AGE_DAYS),
        maxCallsPerMin: JOB_CONFIG.RATE_LIMITS.CONSERVATIVE,
        chunkSize: 8,
      };
    default:
      return baseConfig;
  }
}

export default JOB_CONFIG;
