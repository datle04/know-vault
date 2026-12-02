-- Exploration 1 Approach B. HNSW over cosine, matching the `<=>` in
-- VectorRetriever: only an ORDER BY on that operator can use this index,
-- which is why the exact GROUP BY variant cannot.
CREATE INDEX "ArticleChunk_embedding_hnsw_idx" ON "ArticleChunk"
  USING hnsw (embedding vector_cosine_ops);