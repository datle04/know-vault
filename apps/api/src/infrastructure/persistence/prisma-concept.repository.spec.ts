import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaConceptRepository } from './prisma-concept.repository.js';
import type { PrismaService } from './prisma.service.js';
import { ConceptLink } from '../../domain/concept/concept-link.entity.js';
import { LinkRelation } from '../../domain/concept/link-relation.vo.js';
import { Prisma } from '@prisma/client';

const mockPrisma = {
  concept: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
  },
  conceptLink: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  $queryRaw: vi.fn(),
};

describe('PrismaConceptRepository', () => {
  let repo: PrismaConceptRepository;

  beforeEach(() => {
    vi.resetAllMocks();
    repo = new PrismaConceptRepository(mockPrisma as unknown as PrismaService);
  });

  describe('findRelated()', () => {
    it('derives co-occurrence neighbours and converts counts to strength', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'c2', name: 'Caching', shared: 3 },
      ]);
      mockPrisma.conceptLink.findMany.mockResolvedValue([]);

      const related = await repo.findRelated('c1', 'user-id');

      expect(related).toEqual([
        {
          id: 'c2',
          name: 'Caching',
          relation: 'RELATED',
          strength: 0.75, // 3 / (3 + 1)
          source: 'CO_OCCURRENCE',
        },
      ]);
    });

    it('lets an explicit user link override a derived edge to the same concept', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'c2', name: 'Caching', shared: 3 },
      ]);
      mockPrisma.conceptLink.findMany.mockResolvedValue([
        {
          targetId: 'c2',
          relation: 'PREREQUISITE',
          strength: 0.9,
          target: { name: 'Caching' },
        },
      ]);

      const related = await repo.findRelated('c1', 'user-id');

      expect(related).toHaveLength(1);
      expect(related[0]).toMatchObject({
        id: 'c2',
        relation: 'PREREQUISITE',
        source: 'USER_CREATED',
      });
    });
  });

  describe('findSimilar()', () => {
    it('maps cosine distance to a similarity and labels the source VECTOR', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'c2', name: 'Memoization', similarity: 0.82 },
      ]);

      const similar = await repo.findSimilar('c1', 'user-id', 10);

      expect(similar).toEqual([
        {
          id: 'c2',
          name: 'Memoization',
          relation: 'RELATED',
          strength: 0.82,
          source: 'VECTOR',
        },
      ]);
    });

    it('returns an empty list when nothing comes back (e.g. target not embedded)', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([]);
      expect(await repo.findSimilar('c1', 'user-id')).toEqual([]);
    });
  });

  describe('saveLink()', () => {
    const link = ConceptLink.create({
      sourceId: 'c1',
      targetId: 'c2',
      relation: LinkRelation.RELATED,
    });

    it('saves when the user owns both concepts', async () => {
      mockPrisma.concept.count.mockResolvedValue(2);
      mockPrisma.conceptLink.upsert.mockResolvedValue({});

      expect(await repo.saveLink(link, 'user-id')).toBe(true);
      expect(mockPrisma.conceptLink.upsert).toHaveBeenCalledOnce();
    });

    it('refuses when a concept is not owned by the user', async () => {
      mockPrisma.concept.count.mockResolvedValue(1);

      expect(await repo.saveLink(link, 'user-id')).toBe(false);
      expect(mockPrisma.conceptLink.upsert).not.toHaveBeenCalled();
    });
  });

  describe('deleteLink()', () => {
    it('returns false when nothing was deleted (not owned)', async () => {
      mockPrisma.conceptLink.deleteMany.mockResolvedValue({ count: 0 });
      expect(await repo.deleteLink('c1', 'c2', 'user-id')).toBe(false);
    });

    it('returns true when a link was removed', async () => {
      mockPrisma.conceptLink.deleteMany.mockResolvedValue({ count: 1 });
      expect(await repo.deleteLink('c1', 'c2', 'user-id')).toBe(true);
    });
  });

  describe('findNearestToVector()', () => {
    it('maps rows to concept matches', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([
        { id: 'c2', name: 'B-tree', similarity: 0.91 },
      ]);

      const matches = await repo.findNearestToVector([0.1, 0.2], 'user-id');

      expect(matches).toEqual([{ id: 'c2', name: 'B-tree', similarity: 0.91 }]);
    });

    it('binds the article id as a parameter when scoped', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([]);

      await repo.findNearestToVector([0.1], 'user-id', {
        articleId: 'article-1',
      });

      // The conditional clause arrives as a nested Sql object, so its own bound
      // values have to be unwrapped. The id must be a value, not SQL text.
      const isNested = (v: unknown): v is { values: unknown[] } =>
        typeof v === 'object' &&
        v !== null &&
        Array.isArray((v as { values?: unknown }).values);

      const values = mockPrisma.$queryRaw.mock.calls[0]?.slice(1) ?? [];
      const bound = values.flatMap((v: unknown) =>
        isNested(v) ? v.values : [v],
      );

      expect(bound).toContain('article-1');
    });
  });

  describe('findGraph()', () => {
    it('adds semantic edges only for pairs co-occurrence does not already connect', async () => {
      mockPrisma.concept.findMany.mockResolvedValue([
        { id: 'a', name: 'A', customColor: null, _count: { articles: 1 } },
        { id: 'b', name: 'B', customColor: null, _count: { articles: 1 } },
        { id: 'c', name: 'C', customColor: null, _count: { articles: 1 } },
      ]);
      mockPrisma.conceptLink.findMany.mockResolvedValue([]);
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ sourceId: 'a', targetId: 'b', shared: 2 }])
        .mockResolvedValueOnce([
          { sourceId: 'a', targetId: 'b', similarity: 0.9 }, // already linked → skipped
          { sourceId: 'a', targetId: 'c', similarity: 0.7 }, // new → kept
        ]);

      const graph = await repo.findGraph('user-id');

      expect(graph.nodes).toHaveLength(3);
      const vectorEdges = graph.edges.filter((e) => e.source === 'VECTOR');
      expect(vectorEdges).toHaveLength(1);
      expect(vectorEdges[0]).toMatchObject({
        sourceId: 'a',
        targetId: 'c',
        strength: 0.7,
      });
    });
  });

  describe('deleteOrphaned()', () => {
    it('scopes to the user and requires every reference to be absent', async () => {
      mockPrisma.concept.deleteMany.mockResolvedValue({ count: 2 });

      const removed = await repo.deleteOrphaned('user-id');

      expect(removed).toBe(2);
      expect(mockPrisma.concept.deleteMany).toHaveBeenCalledWith({
        where: {
          userId: 'user-id',
          articles: { none: {} },
          questions: { none: {} },
          noteLinks: { none: {} },
          outgoingLinks: {
            none: { source_type: { in: ['USER_CREATED', 'USER_CONFIRMED'] } },
          },
          incomingLinks: {
            none: { source_type: { in: ['USER_CREATED', 'USER_CONFIRMED'] } },
          },
        },
      });
    });

    // AI_SUGGESTED must not count as liveness, or AI-linked orphan pairs
    // keep each other alive. See ADR-0012.
    it('ignores AI_SUGGESTED links', async () => {
      mockPrisma.concept.deleteMany.mockResolvedValue({ count: 0 });

      await repo.deleteOrphaned('user-id');

      const where = mockPrisma.concept.deleteMany.mock.calls[0]![0].where;
      expect(where.outgoingLinks.none.source_type.in).not.toContain(
        'AI_SUGGESTED',
      );
      expect(where.incomingLinks.none.source_type.in).not.toContain(
        'AI_SUGGESTED',
      );
    });
  });
});
