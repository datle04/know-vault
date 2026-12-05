import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';
import type { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { CONCEPT_FTS, NOTE_FTS } from './fts-source.js';
import {
  FtsHighlighter,
  SNIPPET_MARK_END,
  SNIPPET_MARK_START,
} from './fts-highlighter.js';

const OWNER = 'owner-user';
const OTHER = 'other-user';

const LONG_NOTE = [
  'This note opens with several sentences that have nothing to do with the',
  'query, so that the decisive term sits well past any fixed prefix a naive',
  'snippet would have taken. It keeps going for a while longer to make the',
  'point unambiguous, padding words that carry no signal whatsoever.',
  'The pending list is what makes a GIN index cheap to write to.',
].join(' ');

describe('FtsHighlighter', () => {
  let prisma: PrismaClient;
  let highlighter: FtsHighlighter;

  beforeAll(() => {
    prisma = createTestPrisma();
    highlighter = new FtsHighlighter(prisma as unknown as PrismaService);
  });

  afterAll(() => prisma.$disconnect());

  beforeEach(async () => {
    await resetDatabase(prisma);
    await prisma.user.createMany({
      data: [
        { id: OWNER, email: 'owner@example.invalid', passwordHash: 'x' },
        { id: OTHER, email: 'other@example.invalid', passwordHash: 'x' },
      ],
    });
  });

  it('marks the matched term wherever it sits in the document', async () => {
    await prisma.note.create({
      data: { id: 'n-long', userId: OWNER, content: LONG_NOTE },
    });

    const snippets = await highlighter.snippets({
      source: NOTE_FTS,
      userId: OWNER,
      ids: ['n-long'],
      query: 'pending list',
      mode: 'any',
    });

    const snippet = snippets.get('n-long') ?? '';
    expect(snippet).toContain(
      `${SNIPPET_MARK_START}pending${SNIPPET_MARK_END}`,
    );
    // The whole reason for ts_headline: a 200-character prefix would have cut
    // the term off, which is the bug the rerank excerpt had in PR 5.
    expect(snippet).not.toContain('This note opens');
  });

  it('falls back to the opening fragment when nothing matched', async () => {
    // What an article hit from the semantic side alone looks like: the lexical
    // query matches none of its text.
    await prisma.note.create({
      data: { id: 'n-other', userId: OWNER, content: LONG_NOTE },
    });

    const snippets = await highlighter.snippets({
      source: NOTE_FTS,
      userId: OWNER,
      ids: ['n-other'],
      query: 'kubernetes autoscaling',
      mode: 'any',
    });

    const snippet = snippets.get('n-other') ?? '';
    expect(snippet).not.toBe('');
    expect(snippet).not.toContain(SNIPPET_MARK_START);
    expect(LONG_NOTE).toContain(snippet);
  });

  it('snippets a concept that has no description', async () => {
    await prisma.concept.create({
      data: {
        id: 'c-bare',
        userId: OWNER,
        name: 'pending list',
        nameSlug: 'pending-list',
        description: null,
      },
    });

    const snippets = await highlighter.snippets({
      source: CONCEPT_FTS,
      userId: OWNER,
      ids: ['c-bare'],
      query: 'pending list',
      mode: 'any',
    });

    // Without coalesce in CONCEPT_FTS.text this row yields NULL, not a snippet.
    expect(snippets.get('c-bare')).toContain(SNIPPET_MARK_START);
  });

  it('never snippets another user row, even when asked for its id', async () => {
    await prisma.note.create({
      data: { id: 'n-theirs', userId: OTHER, content: LONG_NOTE },
    });

    const snippets = await highlighter.snippets({
      source: NOTE_FTS,
      userId: OWNER,
      ids: ['n-theirs'],
      query: 'pending list',
      mode: 'any',
    });

    expect(snippets.size).toBe(0);
  });

  it('asks nothing of the database for an empty page', async () => {
    const snippets = await highlighter.snippets({
      source: NOTE_FTS,
      userId: OWNER,
      ids: [],
      query: 'pending list',
      mode: 'any',
    });

    expect(snippets.size).toBe(0);
  });
});
