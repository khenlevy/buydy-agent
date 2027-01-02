/**
 * Tracking of the shadow stock scores: which scores are followed, how their earlier picks are
 * measured, and what counts as a problem. The scanner writes one record per day
 * (`score_track_records`); the admin page and `yarn heal:scan:metrics` read it through the same
 * `assessScoreTrack`, so both show the same problems.
 */

/**
 * Followed scores. Recorded only: nothing in the agent decides, ranks or sizes on them.
 * `treesCashHigh` is the trees score inside the stocks whose cash quality is HIGH: the funnel
 * backtest (2027-01-02) found that pool keeps the trees' lead in more months (17 of 24) while
 * the agent's DCF bar loses it, so it is followed live before any buy rule changes.
 */
export const TRACKED_SCORE_IDS = Object.freeze([
  'trees',
  'elasticNet',
  'pick',
  'treesCashHigh',
]);

/** Stocks in a score's pick list, as in the backtest. */
export const SCORE_TOP_SIZE = 24;

/**
 * Return windows. The return is the stored price change of `path` (split and dividend adjusted),
 * read `lagDays` after the picks: long enough that the window of `tradingDays` sessions, with
 * holidays and a close up to SCORE_MAX_CLOSE_AGE_DAYS old, opens after the pick day. A window that
 * opened earlier would count days the score had already seen. A return above `maxReturn` is a bad
 * price far more often than a real one and counts as unknown, as in the backtest.
 */
export const SCORE_TRACK_HORIZONS = Object.freeze(
  [
    { id: '1M', path: 'PriceChange1M', lagDays: 40, maxReturn: 1.5 },
    { id: '3M', path: 'PriceChange3M', lagDays: 100, maxReturn: 2.5 },
    { id: '6M', path: 'PriceChange6M', lagDays: 192, maxReturn: 4 },
  ].map(Object.freeze),
);

/** A close older than this is a halted or delisted stock: its return is unknown. */
export const SCORE_MAX_CLOSE_AGE_DAYS = 4;

/** Picks with a known return needed before a pick list gets a result. */
export const SCORE_MIN_MEASURED_PICKS = 20;

/**
 * Walk-forward backtest, 6-month window, by score version: what live results are held against.
 * Restated 2027-01-02 over the stocks tradable each month (the first run chose them by today's
 * liquidity, which flattered every basket: trees lead 0.059 then). Provisional: 196 names whose
 * cached prices had expired (193 Korean) are missing; the next full extract after the scanner
 * refreshes prices replaces these. Hold live results against `ic` first: across training seeds the
 * rank correlation moved by 0.002 and the top-24 lead by 2.7 points.
 */
export const SCORE_BACKTEST_6M = Object.freeze({
  'backtest-2027-01-v2': Object.freeze({
    trees: Object.freeze({ lead: 0.041, ic: 0.0503 }),
    elasticNet: Object.freeze({ lead: 0.041, ic: 0.0248 }),
    pick: Object.freeze({ lead: 0.032, ic: 0.0229 }),
    treesCashHigh: Object.freeze({ lead: 0.039, ic: 0.0786 }),
  }),
});

/** Days of records the day-to-day checks compare with. */
export const SCORE_RECENT_RECORDS = 14;

const MAX_RECORD_AGE_DAYS = 3;
const MIN_SCORED_VS_USUAL = 0.8;
const MAX_INPUT_DROP = 0.1;
const MAX_INPUT_GAP_TO_TRAINING = 0.2;
const MIN_KEPT_PICKS = SCORE_TOP_SIZE / 2;
/** A model is refit once its training data ends this long ago: its 6-month window, then 6 more. */
const RETRAIN_AFTER_DAYS = 365;
/** Separate 1-month windows needed before weak results mean anything. */
const MIN_SEPARATE_WINDOWS = 3;
const DAY_MS = 86_400_000;

const dayMs = (date) => Date.parse(`${date}T00:00:00Z`);

/** Whole days from `from` to `to`, both YYYY-MM-DD. */
export function daysBetween(from, to) {
  return Math.round((dayMs(to) - dayMs(from)) / DAY_MS);
}

/** YYYY-MM-DD, `days` before `date`. */
export function dateDaysBefore(date, days) {
  return new Date(dayMs(date) - days * DAY_MS).toISOString().slice(0, 10);
}

function median(values) {
  const sorted = values
    .filter((v) => v != null && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const percent = (share) => `${Math.round(share * 100)}%`;
const shareByPath = (record) =>
  new Map((record?.inputs ?? []).map((entry) => [entry.path, entry]));

/**
 * Results of picks whose windows do not overlap, newest first: daily picks share most of their
 * window, so 30 daily results in a row are close to one result.
 */
export function separateOutcomes(records, scoreId, horizonId) {
  const lag = SCORE_TRACK_HORIZONS.find((h) => h.id === horizonId)?.lagDays;
  const out = [];
  for (const record of [...records].sort((a, b) =>
    b.date.localeCompare(a.date),
  )) {
    const outcome = (record.outcomes ?? []).find(
      (o) => o.horizon === horizonId,
    );
    const result = outcome?.scores?.[scoreId];
    if (result?.lead == null) continue;
    if (
      out.length &&
      daysBetween(outcome.pickedOn, out[out.length - 1].pickedOn) < lag
    ) {
      continue;
    }
    out.push({ pickedOn: outcome.pickedOn, ...result });
  }
  return out;
}

function assessInputs(latest, earlier, add) {
  const before = earlier.map(shareByPath);
  const dropped = [];
  const offTraining = [];
  for (const { path, share, trained } of latest.inputs ?? []) {
    if (share == null) continue;
    const usual = median(before.map((m) => m.get(path)?.share ?? null));
    if (usual != null && usual - share >= MAX_INPUT_DROP) {
      dropped.push(`${path} ${percent(usual)} to ${percent(share)}`);
    }
    if (
      trained != null &&
      Math.abs(share - trained) >= MAX_INPUT_GAP_TO_TRAINING
    ) {
      offTraining.push(
        `${path} ${percent(share)} live, ${percent(trained)} in training`,
      );
    }
  }
  if (dropped.length) {
    add('score_input_dropped', 'warn', dropped.join('; '), dropped.length);
  }
  if (offTraining.length) {
    add(
      'score_input_off_training',
      'info',
      offTraining.join('; '),
      offTraining.length,
    );
  }
}

/**
 * Problems in the daily score records.
 *
 * @param {Array<object>} records `score_track_records` rows in any order; rows older than
 *   SCORE_RECENT_RECORDS may leave out `inputs`
 * @param {{ today: string }} options UTC day, YYYY-MM-DD
 * @returns {Array<{ code: string, severity: 'critical'|'warn'|'info', detail: string,
 *   count: number, score?: string }>}
 */
export function assessScoreTrack(records, { today }) {
  const problems = [];
  const add = (code, severity, detail, count = 1, score = undefined) =>
    problems.push({ code, severity, detail, count, ...(score && { score }) });

  const sorted = [...(records ?? [])].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
  const latest = sorted[0];
  if (!latest) {
    add('score_record_missing', 'warn', 'no daily score record yet');
    return problems;
  }
  const age = daysBetween(latest.date, today);
  if (age > MAX_RECORD_AGE_DAYS) {
    add(
      'score_record_stale',
      'critical',
      `last daily score record is ${latest.date}, ${age} days old`,
    );
  }

  const earlier = sorted.slice(1, SCORE_RECENT_RECORDS);
  for (const id of TRACKED_SCORE_IDS) {
    const now = latest.scores?.[id];
    const scored = now?.scored ?? 0;
    const usual = median(earlier.map((r) => r.scores?.[id]?.scored ?? null));
    if (scored === 0) {
      add(
        'score_missing',
        'critical',
        `${id}: no stock scored on ${latest.date} (pool ${latest.pool ?? 0})`,
        1,
        id,
      );
      continue;
    }
    if (usual && scored < usual * MIN_SCORED_VS_USUAL) {
      add(
        'score_coverage_drop',
        'warn',
        `${id}: ${scored} stocks scored on ${latest.date}, usually ${usual}`,
        1,
        id,
      );
    }
    const sameVersion = earlier[0]?.scores?.[id]?.version === now.version;
    if (sameVersion && now.kept != null && now.kept < MIN_KEPT_PICKS) {
      add(
        'score_picks_jumped',
        'warn',
        `${id}: only ${now.kept} of ${SCORE_TOP_SIZE} picks kept since ${earlier[0].date}`,
        1,
        id,
      );
    }
    const results = separateOutcomes(sorted, id, '1M').filter(
      (r) => r.version === now.version,
    );
    if (results.length >= MIN_SEPARATE_WINDOWS) {
      const ic =
        results.reduce((sum, r) => sum + (r.ic ?? 0), 0) / results.length;
      const lead = results.reduce((sum, r) => sum + r.lead, 0) / results.length;
      if (ic <= 0 || lead <= 0) {
        add(
          'score_results_weak',
          'info',
          `${id}: over ${results.length} separate months, picks led by ${(lead * 100).toFixed(1)} points and rank correlation was ${ic.toFixed(3)}`,
          1,
          id,
        );
      }
    }
  }

  assessInputs(latest, earlier, add);

  const trainedTo = latest.trainedTo;
  if (trainedTo && daysBetween(trainedTo, today) > RETRAIN_AFTER_DAYS) {
    add(
      'score_model_retrain_due',
      'info',
      `models trained on data up to ${trainedTo}`,
    );
  }
  return problems;
}
