/**
 * One ranked retrieval strategy. Exploration 1 compares implementations of this
 * interface, so the benchmark measures the code that ships.
 */
export interface RetrievalHit {
  id: string;
  /** Strategy-specific. Comparable within one retriever, not across them. */
  score: number;
}

export interface RetrievalParams {
  query: string;
  userId: string;
  limit: number;
  offset?: number;
  /** Pre-computed, so a benchmark can measure SQL without an API round trip. */
  queryVector?: number[];
}

export interface Retriever {
  readonly name: string;
  retrieve(params: RetrievalParams): Promise<RetrievalHit[]>;
  count(params: Omit<RetrievalParams, 'limit' | 'offset'>): Promise<number>;
}

/** The retriever `/articles?search=` runs. Bound in ArticlesModule per ADR-0018. */
export const SEARCH_RETRIEVER = 'SEARCH_RETRIEVER';
/** Note and concept search. FTS only for now — see ADR-0020. */
export const NOTE_SEARCH_RETRIEVER = 'NOTE_SEARCH_RETRIEVER';
export const CONCEPT_SEARCH_RETRIEVER = 'CONCEPT_SEARCH_RETRIEVER';
