import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaHighlightRepository } from './prisma-highlight.repository.js';
import type { PrismaService } from './prisma.service.js';
import { Highlight } from '../../domain/highlight/highlight.entity.js';

const content = 'A B-tree keeps data sorted and allows searches in log time.';

const mockPrisma = {
  article: { findFirst: vi.fn() },
  highlight: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
};

const row = (overrides: Record<string, unknown> = {}) => ({
  id: 'hl-1',
  articleId: 'art-1',
  startPos: 2,
  endPos: 8,
  text: 'B-tree',
  color: 'yellow',
  createdAt: new Date('2026-11-01T00:00:00Z'),
  ...overrides,
});

const makeHighlight = (overrides: Record<string, unknown> = {}) =>
  Highlight.create({
    id: 'hl-1',
    articleId: 'art-1',
    startPos: 2,
    endPos: 8,
    text: 'B-tree',
    ...overrides,
  } as Parameters<typeof Highlight.create>[0]);

describe('PrismaHighlightRepository', () => {
  let repo: PrismaHighlightRepository;

  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.article.findFirst.mockResolvedValue({ content });
    mockPrisma.highlight.findMany.mockResolvedValue([]);
    repo = new PrismaHighlightRepository(
      mockPrisma as unknown as PrismaService,
    );
  });

  describe('create()', () => {
    it('inserts when the anchor matches and nothing overlaps', async () => {
      const result = await repo.create(makeHighlight(), 'user-1');

      expect(result).toEqual({ ok: true });
      expect(mockPrisma.highlight.create).toHaveBeenCalledWith({
        data: {
          id: 'hl-1',
          articleId: 'art-1',
          startPos: 2,
          endPos: 8,
          text: 'B-tree',
          color: 'yellow',
        },
      });
    });

    it('scopes the article lookup to the user', async () => {
      await repo.create(makeHighlight(), 'user-1');

      expect(mockPrisma.article.findFirst).toHaveBeenCalledWith({
        where: { id: 'art-1', userId: 'user-1' },
        select: { content: true },
      });
    });

    it('refuses an article owned by someone else', async () => {
      mockPrisma.article.findFirst.mockResolvedValue(null);

      const result = await repo.create(makeHighlight(), 'user-1');

      expect(result).toEqual({ ok: false, reason: 'ARTICLE_NOT_FOUND' });
      expect(mockPrisma.highlight.create).not.toHaveBeenCalled();
    });

    it('refuses when the content no longer spans the cached text', async () => {
      mockPrisma.article.findFirst.mockResolvedValue({
        content: `Note. ${content}`,
      });

      const result = await repo.create(makeHighlight(), 'user-1');

      expect(result).toEqual({ ok: false, reason: 'ANCHOR_MISMATCH' });
      expect(mockPrisma.highlight.create).not.toHaveBeenCalled();
    });

    it('refuses an overlapping range', async () => {
      mockPrisma.highlight.findMany.mockResolvedValue([
        row({ id: 'hl-0', startPos: 7, endPos: 12, text: 'e kee' }),
      ]);

      const result = await repo.create(makeHighlight(), 'user-1');

      expect(result).toEqual({ ok: false, reason: 'OVERLAPS_EXISTING' });
      expect(mockPrisma.highlight.create).not.toHaveBeenCalled();
    });

    it('allows a range adjacent to an existing one', async () => {
      mockPrisma.highlight.findMany.mockResolvedValue([
        row({ id: 'hl-0', startPos: 8, endPos: 13, text: ' keep' }),
      ]);

      const result = await repo.create(makeHighlight(), 'user-1');

      expect(result).toEqual({ ok: true });
      expect(mockPrisma.highlight.create).toHaveBeenCalledOnce();
    });
  });

  describe('findAllByArticle()', () => {
    it('filters by owner and returns domain entities in document order', async () => {
      mockPrisma.highlight.findMany.mockResolvedValue([row()]);

      const highlights = await repo.findAllByArticle('art-1', 'user-1');

      expect(mockPrisma.highlight.findMany).toHaveBeenCalledWith({
        where: { articleId: 'art-1', article: { userId: 'user-1' } },
        orderBy: { startPos: 'asc' },
      });
      const [first] = highlights;
      expect(first).toBeInstanceOf(Highlight);
      expect(first?.text).toBe('B-tree');
    });
  });

  describe('delete()', () => {
    it('deletes through the article owner and reports success', async () => {
      mockPrisma.highlight.deleteMany.mockResolvedValue({ count: 1 });

      await expect(repo.delete('hl-1', 'user-1')).resolves.toBe(true);
      expect(mockPrisma.highlight.deleteMany).toHaveBeenCalledWith({
        where: { id: 'hl-1', article: { userId: 'user-1' } },
      });
    });

    it('reports failure when nothing matched', async () => {
      mockPrisma.highlight.deleteMany.mockResolvedValue({ count: 0 });

      await expect(repo.delete('hl-1', 'user-1')).resolves.toBe(false);
    });
  });
});
