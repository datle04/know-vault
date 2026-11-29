import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NoteConceptSuggester } from './note-concept-suggester.service.js';
import type { AIProvider } from '../ai/providers/ai-provider.interface.js';
import type { IConceptRepository } from '../../domain/concept/concept.repository.js';
import type { PrismaService } from '../../infrastructure/persistence/prisma.service.js';

const mockEmbedder = {
  name: 'gemini-embedding',
  generateEmbedding: vi.fn(),
  generateText: vi.fn(),
  generateJSON: vi.fn(),
};

const mockConcepts = { findNearestToVector: vi.fn() };

const mockPrisma = { aICallLog: { create: vi.fn() } };

const embedding = {
  embedding: [0.1, 0.2],
  inputTokens: 5,
  costUsd: 0,
  latencyMs: 12,
};

describe('NoteConceptSuggester', () => {
  let suggester: NoteConceptSuggester;

  beforeEach(() => {
    vi.resetAllMocks();
    mockEmbedder.generateEmbedding.mockResolvedValue(embedding);
    mockPrisma.aICallLog.create.mockResolvedValue({});

    suggester = new NoteConceptSuggester(
      mockEmbedder as unknown as AIProvider,
      mockConcepts as unknown as IConceptRepository,
      mockPrisma as unknown as PrismaService,
    );
  });

  it('prefers the concepts of the note article', async () => {
    mockConcepts.findNearestToVector.mockResolvedValue([
      { id: 'c1', name: 'B-tree', similarity: 0.9 },
    ]);

    const ids = await suggester.suggest('index pages', 'user-id', 'article-1');

    expect(ids).toEqual(['c1']);
    expect(mockConcepts.findNearestToVector).toHaveBeenCalledTimes(1);
    expect(mockConcepts.findNearestToVector).toHaveBeenCalledWith(
      embedding.embedding,
      'user-id',
      expect.objectContaining({ articleId: 'article-1' }),
    );
  });

  it('widens to every concept when the article offers none', async () => {
    mockConcepts.findNearestToVector
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'c9', name: 'Caching', similarity: 0.8 }]);

    const ids = await suggester.suggest(
      'cache eviction',
      'user-id',
      'article-1',
    );

    expect(ids).toEqual(['c9']);
    const second = mockConcepts.findNearestToVector.mock.calls[1]?.[2];
    expect(second).not.toHaveProperty('articleId');
  });

  it('skips the scoped query for a note with no article', async () => {
    mockConcepts.findNearestToVector.mockResolvedValue([]);

    await suggester.suggest('standalone thought', 'user-id', null);

    expect(mockConcepts.findNearestToVector).toHaveBeenCalledTimes(1);
  });

  it('truncates the content before embedding it', async () => {
    mockConcepts.findNearestToVector.mockResolvedValue([]);

    await suggester.suggest('x'.repeat(50_000), 'user-id', null);

    const sent = mockEmbedder.generateEmbedding.mock.calls[0]?.[0] as string;
    expect(sent).toHaveLength(4_000);
  });

  it('logs the embedding call', async () => {
    mockConcepts.findNearestToVector.mockResolvedValue([]);

    await suggester.suggest('anything', 'user-id', null);

    expect(mockPrisma.aICallLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-id',
        operation: 'embed_note',
      }),
    });
  });

  // A suggestion must never cost the user the note they wrote.
  it('returns no suggestions when the embedder fails', async () => {
    mockEmbedder.generateEmbedding.mockRejectedValue(new Error('quota'));

    const ids = await suggester.suggest('anything', 'user-id', null);

    expect(ids).toEqual([]);
  });
});
