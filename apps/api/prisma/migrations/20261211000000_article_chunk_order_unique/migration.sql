-- Replace the (articleId, order) index with a unique constraint so chunk writes
-- can upsert on a stable key instead of delete-and-recreate.
DROP INDEX "ArticleChunk_articleId_order_idx";

CREATE UNIQUE INDEX "ArticleChunk_articleId_order_key"
  ON "ArticleChunk"("articleId", "order");