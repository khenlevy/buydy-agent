/** Pick the stock archetype and the score it ranks by. */
import { finiteOrNull } from '@buydy/iso-js';

/** One-week drop (decimal) that marks a contagion plunge. */
const CONTAGION_WEEK_DROP = -0.07;

/**
 * @param {object} metrics
 * @param {boolean} trap earnings-miss trap blocks the contagion archetype
 * @returns {{ archetype: string, rankScore: number|null }}
 */
export function pickStockArchetype(metrics, trap) {
  const postBeat = finiteOrNull(metrics.PostBeatPullbackScore);
  if (postBeat != null) {
    return { archetype: 'POST_BEAT_PULLBACK', rankScore: postBeat };
  }
  const week = finiteOrNull(metrics.PriceChange1W);
  const plunge = finiteOrNull(metrics.PlungeDislocationScore);
  if (week != null && week <= CONTAGION_WEEK_DROP && !trap && plunge != null) {
    return { archetype: 'CONTAGION_PLUNGE', rankScore: plunge };
  }
  return {
    archetype: 'DEEP_VALUE_COMPOUNDER',
    rankScore:
      finiteOrNull(metrics.QualityAdjustedUpside) ??
      finiteOrNull(metrics.LoserDislocationScore),
  };
}
