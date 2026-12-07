import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SearchService } from './search.service.js';
import { FtsHighlighter } from '../../common/retrieval/fts-highlighter.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type {
  RetrievalHit,
  Retriever,
} from '../../common/retrieval/retriever.js';

const USER = 'user-1';

function retriever(name: string, hits: RetrievalHit[] = []) {
  return {
    name,
    retrieve: vi.fn(async () => hits),
    count: vi.fn(async () => hits.length),
  } satisfies Retriever & { retrieve: ReturnType<typeof vi.fn> };
}

function hit(id: string, score: number): RetrievalHit {
  return { id, score };
}

describe('SearchService', () => {
  let articles: ReturnType<typeof retriever>;
  let notes: ReturnType<typeof retriever>;
  let concepts: ReturnType<typeof retriever>;
  let prisma: {
    article: { findMany: ReturnType<typeof vi.fn> };
    note: { findMany: ReturnType<typeof vi.fn> };
    concept: { findMany: ReturnType<typeof vi.fn> };
  };
  let highlighter: { snippets: ReturnType<typeof vi.fn> };
  let service: SearchService;

  beforeEach(() => {
    articles = retriever('hybrid-k10-w1:4');
    notes = retriever('note-fts-any');
    concepts = retriever('concept-fts-any');
    prisma = {
      article: { findMany: vi.fn(async () => []) },
      note: { findMany: vi.fn(async () => []) },
      concept: { findMany: vi.fn(async () => []) },
    };
    highlighter = { snippets: vi.fn(async () => new Map<string, string>()) };

    service = new SearchService(
      articles,
      notes,
      concepts,
      prisma as unknown as PrismaService,
      highlighter as unknown as FtsHighlighter,
    );
  });

  it('queries all three types for type=all', async () => {
    const result = await service.search(USER, { q: 'cache', type: 'all' });

    expect(articles.retrieve).toHaveBeenCalledTimes(1);
    expect(notes.retrieve).toHaveBeenCalledTimes(1);
    expect(concepts.retrieve).toHaveBeenCalledTimes(1);
    expect(Object.keys(result).sort()).toEqual([
      'articles',
      'concepts',
      'notes',
      'query',
    ]);
  });

  it('omits the groups it was not asked for', async () => {
    const result = await service.search(USER, { q: 'cache', type: 'notes' });

    expect(articles.retrieve).not.toHaveBeenCalled();
    expect(concepts.retrieve).not.toHaveBeenCalled();
    // Absent, not empty: an empty array would claim the type was searched.
    expect(result).not.toHaveProperty('articles');
    expect(result).toHaveProperty('notes');
  });

  it('asks for one row past the page', async () => {
    await service.search(USER, { q: 'cache', type: 'notes', limit: 5 });

    expect(notes.retrieve).toHaveBeenCalledWith({
      query: 'cache',
      userId: USER,
      limit: 6,
    });
  });

  it('reports hasMore from the extra row without serving it', async () => {
    notes.retrieve.mockResolvedValue([
      hit('n1', 0.5),
      hit('n2', 0.4),
      hit('n3', 0.3),
    ]);
    prisma.note.findMany.mockResolvedValue([
      { id: 'n1', articleId: null, createdAt: new Date(0), article: null },
      { id: 'n2', articleId: null, createdAt: new Date(0), article: null },
    ]);

    const result = await service.search(USER, {
      q: 'cache',
      type: 'notes',
      limit: 2,
    });

    expect(result.notes?.hasMore).toBe(true);
    expect(result.notes?.results.map((row) => row.id)).toEqual(['n1', 'n2']);
  });

  it('reapplies the ranking that findMany reordered', async () => {
    notes.retrieve.mockResolvedValue([hit('n3', 0.9), hit('n1', 0.5)]);
    prisma.note.findMany.mockResolvedValue([
      { id: 'n1', articleId: null, createdAt: new Date(0), article: null },
      { id: 'n3', articleId: null, createdAt: new Date(0), article: null },
    ]);

    const result = await service.search(USER, { q: 'cache', type: 'notes' });

    expect(result.notes?.results.map((row) => row.id)).toEqual(['n3', 'n1']);
    expect(result.notes?.results[0]?.score).toBe(0.9);
  });

  it('attaches the snippet for each hit', async () => {
    notes.retrieve.mockResolvedValue([hit('n1', 0.5)]);
    prisma.note.findMany.mockResolvedValue([
      { id: 'n1', articleId: null, createdAt: new Date(0), article: null },
    ]);
    highlighter.snippets.mockResolvedValue(
      new Map([['n1', 'the «pending» list']]),
    );

    const result = await service.search(USER, { q: 'pending', type: 'notes' });

    expect(result.notes?.results[0]?.snippet).toBe('the «pending» list');
  });

  it('flattens the parent article title a note is identified by', async () => {
    notes.retrieve.mockResolvedValue([hit('n1', 0.5)]);
    prisma.note.findMany.mockResolvedValue([
      {
        id: 'n1',
        articleId: 'a1',
        createdAt: new Date(0),
        article: { title: 'GIN internals' },
      },
    ]);

    const result = await service.search(USER, { q: 'cache', type: 'notes' });

    expect(result.notes?.results[0]?.articleTitle).toBe('GIN internals');
    expect(result.notes?.results[0]).not.toHaveProperty('article');
  });

  it('drops a hit whose row no longer exists', async () => {
    // Deleted between retrieve and findMany; rendering it as undefined is worse.
    notes.retrieve.mockResolvedValue([hit('gone', 0.9), hit('n1', 0.5)]);
    prisma.note.findMany.mockResolvedValue([
      { id: 'n1', articleId: null, createdAt: new Date(0), article: null },
    ]);

    const result = await service.search(USER, { q: 'cache', type: 'notes' });

    expect(result.notes?.results.map((row) => row.id)).toEqual(['n1']);
  });

  it('skips the row fetch and the highlighter when nothing matched', async () => {
    const result = await service.search(USER, { q: 'cache', type: 'all' });

    expect(prisma.note.findMany).not.toHaveBeenCalled();
    expect(prisma.article.findMany).not.toHaveBeenCalled();
    expect(highlighter.snippets).not.toHaveBeenCalled();
    expect(result.notes).toEqual({ results: [], hasMore: false });
  });

  it('gives each empty group its own object', async () => {
    const result = await service.search(USER, { q: 'cache', type: 'all' });

    expect(result.notes).not.toBe(result.articles);
  });
});
