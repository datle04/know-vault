-- Exploration 1 Approach A+, extended to the two tables /api/search adds.
-- Each expression must match `ftsVector` in fts-source.ts character for
-- character, or the planner ignores the index.

-- A note has no title, so content is all there is to match on.
CREATE INDEX "Note_fts_idx" ON "Note"
  USING GIN (to_tsvector('english', content));

-- coalesce, or a concept with no description drops out of search entirely.
CREATE INDEX "Concept_fts_idx" ON "Concept"
  USING GIN (to_tsvector('english', name || ' ' || coalesce(description, '')));
