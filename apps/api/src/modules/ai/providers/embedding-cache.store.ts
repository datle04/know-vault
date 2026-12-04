/** Where a cached embedding lives. Implemented in infrastructure/persistence. */
export interface EmbeddingCacheStore {
  /** Also records the hit, so the cache's value is measurable. */
  get(hash: string, model: string): Promise<CachedEmbedding | null>;
  set(hash: string, model: string, vector: number[]): Promise<void>;
}

export interface CachedEmbedding {
  vector: number[];
  dimensions: number;
}

export const EMBEDDING_CACHE_STORE = 'EMBEDDING_CACHE_STORE';
