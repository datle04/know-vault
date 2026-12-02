/** Standard RRF constant from Cormack et al. 2009. */
export const RRF_K = 60;

export type FusedHit = { id: string; score: number };

/**
 * Reciprocal rank fusion. Reads positions only, so two rankers with
 * incomparable scores — `ts_rank` and cosine — need no shared scale.
 */
export function reciprocalRankFusion(
  lists: readonly (readonly string[])[],
  k: number = RRF_K,
  /** Per-list multiplier; a noisy ranker can be down-weighted instead of dropped. */
  weights?: readonly number[],
): FusedHit[] {
  if (k <= 0) throw new Error(`RRF k must be positive, got ${k}`);
  if (weights && weights.length !== lists.length) {
    throw new Error(`${weights.length} weights for ${lists.length} lists`);
  }
  if (weights?.some((w) => w <= 0)) {
    throw new Error('RRF weights must be positive');
  }

  const scores = new Map<string, number>();

  for (const [listIndex, list] of lists.entries()) {
    const weight = weights?.[listIndex] ?? 1;
    const seen = new Set<string>();
    for (const [index, id] of list.entries()) {
      // A duplicate would be counted twice and silently outrank everything.
      if (seen.has(id)) throw new Error(`Duplicate id in ranked list: ${id}`);
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + weight / (k + index + 1));
    }
  }

  return (
    [...scores]
      .map(([id, score]) => ({ id, score }))
      // Id breaks ties so the order is deterministic across runs.
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  );
}
