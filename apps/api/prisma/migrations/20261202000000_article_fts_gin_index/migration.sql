-- Exploration 1 Approach A+. Expression index matching the FtsRetriever
-- predicate exactly, so the planner can replace the sequential scan.
CREATE INDEX "Article_fts_idx" ON "Article"
  USING GIN (to_tsvector('english', title || ' ' || content));