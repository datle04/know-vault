/**
 * Edge strength derived from a raw co-occurrence count.
 *
 * Saturating and parameter-free: 1 shared article → 0.5, 2 → 0.67, 3 → 0.75,
 * approaching but never reaching 1. A more principled measure (Jaccard, PMI)
 * is a refinement tracked in ADR-0009.
 */
export function coOccurrenceStrength(sharedArticles: number): number {
  if (sharedArticles <= 0) return 0;
  return sharedArticles / (sharedArticles + 1);
}
