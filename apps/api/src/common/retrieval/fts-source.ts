import { Prisma } from '@prisma/client';

/** 'all' requires every lexeme, 'any' requires one. */
export type FtsMode = 'all' | 'any';

/**
 * A searchable table and the text expression indexed for it. Both fields are
 * module constants — nothing here is ever built from user input.
 */
export interface FtsSource {
  /** Prefix of the retriever name; the Exploration 1 reports key on it. */
  label: string;
  from: Prisma.Sql;
  /** Must match the GIN expression index character for character. */
  text: Prisma.Sql;
}

export const ARTICLE_FTS: FtsSource = {
  label: 'fts',
  from: Prisma.sql`"Article"`,
  text: Prisma.sql`title || ' ' || content`,
};

export const NOTE_FTS: FtsSource = {
  label: 'note-fts',
  from: Prisma.sql`"Note"`,
  // A note has no title, so content is all there is to match on.
  text: Prisma.sql`content`,
};

export const CONCEPT_FTS: FtsSource = {
  label: 'concept-fts',
  from: Prisma.sql`"Concept"`,
  // Without coalesce, a concept with no description drops out of search.
  text: Prisma.sql`name || ' ' || coalesce(description, '')`,
};

/** websearch_to_tsquery parses and escapes; replace flips its implicit AND. */
export function ftsQuery(query: string, mode: FtsMode): Prisma.Sql {
  return mode === 'any'
    ? Prisma.sql`replace(websearch_to_tsquery('english', ${query})::text, '&', '|')::tsquery`
    : Prisma.sql`plainto_tsquery('english', ${query})`;
}

/** Shared, so the retriever and the highlighter cannot drift apart. */
export function ftsVector(source: FtsSource): Prisma.Sql {
  return Prisma.sql`to_tsvector('english', ${source.text})`;
}
