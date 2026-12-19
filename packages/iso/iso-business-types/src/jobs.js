import jobTypesImport from './jobTypes.json' with { type: 'json' };
import { getStocksCycleWorkflow } from './cycleWorkflow.js';

export const jobTypes = jobTypesImport;

/**
 * Get all job types as an array
 * @returns {Array} Array of all job type definitions
 */
export function getJobs() {
  return jobTypes;
}

/**
 * Get job types mapped by their ID/name for quick lookup
 * @returns {Object} Object with job IDs as keys and job definitions as values
 */
export function getJobsMapByType() {
  return jobTypes.reduce((map, job) => {
    map[job.id] = job;
    map[job.name] = job; // Also map by name for backward compatibility
    return map;
  }, {});
}

/**
 * Get job types grouped by category
 * @returns {Object} Object with categories as keys and arrays of jobs as values
 */
export function getJobsByCategory() {
  return jobTypes.reduce((groups, job) => {
    if (!groups[job.category]) {
      groups[job.category] = [];
    }
    groups[job.category].push(job);
    return groups;
  }, {});
}

/**
 * Get job types grouped by scope
 * @returns {Object} Object with scopes as keys and arrays of jobs as values
 */
export function getJobsByScope() {
  return jobTypes.reduce((groups, job) => {
    if (!groups[job.scope]) {
      groups[job.scope] = [];
    }
    groups[job.scope].push(job);
    return groups;
  }, {});
}

/**
 * Get job types filtered by enabled status
 * @param {boolean} enabled - Whether to get enabled (true) or disabled (false) jobs
 * @returns {Array} Array of job type definitions
 */
export function getJobsByEnabledStatus(enabled = true) {
  return jobTypes.filter((job) => job.enabled === enabled);
}

/**
 * Get job types filtered by priority
 * @param {string} priority - Priority level to filter by
 * @returns {Array} Array of job type definitions
 */
export function getJobsByPriority(priority) {
  return jobTypes.filter((job) => job.priority === priority);
}

/**
 * Get job types that have a specific dependency
 * @param {string} dependencyId - The job ID that other jobs depend on
 * @returns {Array} Array of job type definitions that depend on the specified job
 */
export function getJobsByDependency(dependencyId) {
  return jobTypes.filter((job) => job.dependencies.includes(dependencyId));
}

/**
 * Get job types filtered by tags
 * @param {string|Array} tags - Tag or array of tags to filter by
 * @returns {Array} Array of job type definitions
 */
export function getJobsByTags(tags) {
  const tagArray = Array.isArray(tags) ? tags : [tags];
  return jobTypes.filter((job) =>
    tagArray.some((tag) => job.tags.includes(tag)),
  );
}

/**
 * Get a specific job type by ID or name
 * @param {string} identifier - Job ID or name
 * @returns {Object|null} Job type definition or null if not found
 */
export function getJobById(identifier) {
  return (
    jobTypes.find((job) => job.id === identifier || job.name === identifier) ||
    null
  );
}

/**
 * Get job types that run on a specific schedule
 * @param {string} cronDefinition - Cron expression to match
 * @returns {Array} Array of job type definitions
 */
export function getJobsByCron(cronDefinition) {
  return jobTypes.filter((job) => job.cronDefinition === cronDefinition);
}

/**
 * Get job types that run daily
 * @returns {Array} Array of daily job type definitions
 */
export function getDailyJobs() {
  return getJobsByTags('daily');
}

/**
 * Get job types that run weekly
 * @returns {Array} Array of weekly job type definitions
 */
export function getWeeklyJobs() {
  return getJobsByTags('weekly');
}

/**
 * Get job types that process large cap stocks
 * @returns {Array} Array of large cap job type definitions
 */
export function getLargeCapJobs() {
  return getJobsByScope('large-cap');
}

/**
 * Get job types that process all stocks
 * @returns {Array} Array of all-stocks job type definitions
 */
export function getAllStocksJobs() {
  return getJobsByScope('all');
}

/**
 * Get job execution order based on dependencies
 * @returns {Array} Array of job type definitions in execution order
 */
export function getJobsInExecutionOrder() {
  const jobs = [...jobTypes];
  const ordered = [];
  const processed = new Set();

  function processJob(job) {
    if (processed.has(job.id)) return;

    // Process dependencies first
    job.dependencies.forEach((depId) => {
      const depJob = jobs.find((j) => j.id === depId);
      if (depJob) {
        processJob(depJob);
      }
    });

    ordered.push(job);
    processed.add(job.id);
  }

  jobs.forEach(processJob);
  return ordered;
}

/**
 * Production cycled-list order: cycleWorkflow.js enriched with jobTypes metadata.
 * Prefer this over getJobsInExecutionOrder() for cycle/UI sequencing.
 */
export function getJobsInCycleWorkflowOrder() {
  const byId = getJobsMapByType();
  return getStocksCycleWorkflow().map((entry) => {
    const meta = byId[entry.functionName];
    return meta
      ? { ...meta, workflowName: entry.name, skipped: entry.skipped === true }
      : { id: entry.functionName, ...entry };
  });
}

/**
 * Get job types with their schedule information formatted for UI display
 * @returns {Array} Array of job type definitions with formatted schedule info
 */
export function getJobsWithScheduleInfo() {
  return jobTypes.map((job) => ({
    ...job,
    scheduleInfo: {
      cron: job.cronDefinition,
      description: job.cronDescription,
      timezone: job.timezone,
      nextRun: null, // Could be calculated with a cron parser library
      isRecurring: true,
    },
  }));
}

/**
 * Validate job type definition
 * @param {Object} job - Job type definition to validate
 * @returns {Object} Validation result with isValid boolean and errors array
 */
export function validateJobType(job) {
  const errors = [];
  const required = [
    'id',
    'name',
    'displayName',
    'description',
    'category',
    'scope',
    'cronDefinition',
  ];

  required.forEach((field) => {
    if (!job[field]) {
      errors.push(`Missing required field: ${field}`);
    }
  });

  if (job.dependencies && !Array.isArray(job.dependencies)) {
    errors.push('Dependencies must be an array');
  }

  if (job.tags && !Array.isArray(job.tags)) {
    errors.push('Tags must be an array');
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Get job statistics
 * @returns {Object} Statistics about job types
 */
export function getJobStatistics() {
  const stats = {
    total: jobTypes.length,
    byCategory: {},
    byScope: {},
    byPriority: {},
    byEnabled: { enabled: 0, disabled: 0 },
    bySchedule: { daily: 0, weekly: 0, other: 0 },
  };

  jobTypes.forEach((job) => {
    // Count by category
    stats.byCategory[job.category] = (stats.byCategory[job.category] || 0) + 1;

    // Count by scope
    stats.byScope[job.scope] = (stats.byScope[job.scope] || 0) + 1;

    // Count by priority
    stats.byPriority[job.priority] = (stats.byPriority[job.priority] || 0) + 1;

    // Count by enabled status
    stats.byEnabled[job.enabled ? 'enabled' : 'disabled']++;

    // Count by schedule
    if (job.tags.includes('daily')) {
      stats.bySchedule.daily++;
    } else if (job.tags.includes('weekly')) {
      stats.bySchedule.weekly++;
    } else {
      stats.bySchedule.other++;
    }
  });

  return stats;
}
