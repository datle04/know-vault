import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConceptEmbeddingService } from './concept-embedding.service.js';
import type { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import type { AIProvider } from '../ai/providers/ai-provider.interface.js';

const mockEmbedder = {
  name: 'gemini-embedding',
  generateText: vi.fn(),
  generateJSON: vi.fn(),
  generateEmbedding: vi.fn(),
};

const mockPrisma = {
  $executeRaw: vi.fn(),
  $queryRaw: vi.fn(),
  aICallLog: { create: vi.fn() },
};

describe('ConceptEmbeddingService', () => {
  let service: ConceptEmbeddingService;

  beforeEach(() => {
    vi.resetAllMocks();
    mockEmbedder.name = 'gemini-embedding';
    mockPrisma.aICallLog.create.mockResolvedValue({});
    mockPrisma.$executeRaw.mockResolvedValue(1);
    service = new ConceptEmbeddingService(
      mockEmbedder as unknown as AIProvider,
      mockPrisma as unknown as PrismaService,
    );
  });

  it('embeds name + description and logs the cost', async () => {
    mockEmbedder.generateEmbedding.mockResolvedValue({
      embedding: [0.1, 0.2, 0.3],
      inputTokens: 12,
      costUsd: 0.00001,
      latencyMs: 40,
    });

    await service.embedConcept('c1', 'Caching', 'Storing results', 'user-id');

    expect(mockEmbedder.generateEmbedding).toHaveBeenCalledWith(
      'Caching. Storing results',
    );
    expect(mockPrisma.$executeRaw).toHaveBeenCalledOnce();
    expect(mockPrisma.aICallLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          operation: 'embed_concept',
          costUsd: 0.00001,
          success: true,
        }),
      }),
    );
  });

  it('embeds name only when there is no description', async () => {
    mockEmbedder.generateEmbedding.mockResolvedValue({
      embedding: [0.1],
      inputTokens: 3,
      costUsd: 0,
      latencyMs: 10,
    });

    await service.embedConcept('c1', 'Caching', null, 'user-id');

    expect(mockEmbedder.generateEmbedding).toHaveBeenCalledWith('Caching');
  });

  it('continues past a failing concept during article embedding', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([
      { id: 'c1', name: 'A', description: null },
      { id: 'c2', name: 'B', description: null },
    ]);
    mockEmbedder.generateEmbedding
      .mockRejectedValueOnce(new Error('quota'))
      .mockResolvedValueOnce({
        embedding: [0.5],
        inputTokens: 2,
        costUsd: 0,
        latencyMs: 5,
      });

    await service.embedArticleConcepts('article-id', 'user-id');

    // c1 failed, c2 still embedded.
    expect(mockEmbedder.generateEmbedding).toHaveBeenCalledTimes(2);
    expect(mockPrisma.$executeRaw).toHaveBeenCalledOnce();
  });
});
