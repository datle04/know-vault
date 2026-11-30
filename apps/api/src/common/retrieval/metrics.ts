/**
 * Retrieval quality metrics over binary relevance judgements.
 * Graded relevance is out of scope: a document is relevant or it is not.
 */

export interface RankedResult {
  /** Document ids in rank order, best first. Must be distinct. */
  ranked: readonly string[];
  /** Ids judged relevant for this query. Must not be empty. */
  relevant: readonly string[];
}

function assertUsable({ ranked, relevant }: RankedResult, k: number): void {
  if (!Number.isInteger(k) || k < 1) {
    throw new RangeError(`k must be a positive integer, received ${k}`);
  }
  // A query with nothing judged relevant would silently score 0 and drag every
  // average down. That is a defect in the query set, not a result.
  if (relevant.length === 0) {
    throw new Error(
      'A benchmark query must have at least one relevant document',
    );
  }
  if (new Set(ranked).size !== ranked.length) {
    throw new Error('A retriever must not return the same document twice');
  }
}

/** Share of the relevant documents that appear in the top k. */
export function recallAt(k: number, result: RankedResult): number {
  assertUsable(result, k);
  const relevant = new Set(result.relevant);
  const found = result.ranked
    .slice(0, k)
    .filter((id) => relevant.has(id)).length;
  return found / relevant.size;
}

/** 1 / rank of the first relevant document, or 0 if none was retrieved. */
export function reciprocalRank(result: RankedResult): number {
  assertUsable(result, 1);
  const relevant = new Set(result.relevant);
  const index = result.ranked.findIndex((id) => relevant.has(id));
  return index === -1 ? 0 : 1 / (index + 1);
}

/**
 * Normalised discounted cumulative gain. Position matters: a relevant document
 * at rank 1 is worth more than the same document at rank 10.
 */
export function ndcgAt(k: number, result: RankedResult): number {
  assertUsable(result, k);
  const relevant = new Set(result.relevant);

  const discount = (position: number) => 1 / Math.log2(position + 1);

  const dcg = result.ranked
    .slice(0, k)
    .reduce(
      (sum, id, i) => (relevant.has(id) ? sum + discount(i + 1) : sum),
      0,
    );

  // The ideal ranking puts every relevant document first, as many as fit in k.
  const ideal = Array.from({
    length: Math.min(relevant.size, k),
  }).reduce<number>((sum, _, i) => sum + discount(i + 1), 0);

  return ideal === 0 ? 0 : dcg / ideal;
}

/** Arithmetic mean, for aggregating one metric across a query set. */
export function mean(values: readonly number[]): number {
  if (values.length === 0)
    throw new Error('Cannot average an empty set of queries');
  return values.reduce((a, b) => a + b, 0) / values.length;
}
