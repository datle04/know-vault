import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaNoteRepository } from './prisma-note.repository.js';
import type { PrismaService } from './prisma.service.js';
import { Note } from '../../domain/note/note.entity.js';

const mockPrisma = {
  note: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  },
  noteConcept: { deleteMany: vi.fn(), createMany: vi.fn() },
  article: { count: vi.fn() },
  highlight: { count: vi.fn() },
  concept: { count: vi.fn() },
  $transaction: vi.fn(),
};

const makeNote = (overrides: Parameters<typeof Note.create>[0] | object = {}) =>
  Note.create({
    id: 'note-1',
    userId: 'user-1',
    content: 'A note',
    ...overrides,
  } as Parameters<typeof Note.create>[0]);

describe('PrismaNoteRepository', () => {
  let repo: PrismaNoteRepository;

  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.$transaction.mockResolvedValue([]);
    repo = new PrismaNoteRepository(mockPrisma as unknown as PrismaService);
  });

  describe('save()', () => {
    it('writes a note with no references', async () => {
      const result = await repo.save(makeNote(), 'user-1');

      expect(result).toEqual({ ok: true });
      expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
    });

    it('refuses an article owned by someone else', async () => {
      mockPrisma.article.count.mockResolvedValue(0);

      const result = await repo.save(
        makeNote({ articleId: 'other-article' }),
        'user-1',
      );

      expect(result).toEqual({ ok: false, reason: 'FORBIDDEN_REFERENCE' });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses when not every concept belongs to the user', async () => {
      mockPrisma.concept.count.mockResolvedValue(1);

      const result = await repo.save(
        makeNote({ conceptIds: ['c1', 'c2'] }),
        'user-1',
      );

      expect(result).toEqual({ ok: false, reason: 'FORBIDDEN_REFERENCE' });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses a highlight that another note already annotates', async () => {
      mockPrisma.article.count.mockResolvedValue(1);
      mockPrisma.highlight.count.mockResolvedValue(1);
      mockPrisma.note.findFirst.mockResolvedValue({ id: 'other-note' });

      const result = await repo.save(
        makeNote({ articleId: 'a-1', highlightId: 'hl-1' }),
        'user-1',
      );

      expect(result).toEqual({
        ok: false,
        reason: 'HIGHLIGHT_ALREADY_ANNOTATED',
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('does not treat the note itself as the highlight occupant', async () => {
      mockPrisma.article.count.mockResolvedValue(1);
      mockPrisma.highlight.count.mockResolvedValue(1);
      mockPrisma.note.findFirst.mockResolvedValue(null);

      const result = await repo.save(
        makeNote({ articleId: 'a-1', highlightId: 'hl-1' }),
        'user-1',
      );

      expect(result).toEqual({ ok: true });
      expect(mockPrisma.note.findFirst).toHaveBeenCalledWith({
        where: { highlightId: 'hl-1', id: { not: 'note-1' } },
        select: { id: true },
      });
    });
  });

  describe('delete()', () => {
    it('scopes the delete to the user and reports whether a row was removed', async () => {
      mockPrisma.note.deleteMany.mockResolvedValue({ count: 1 });

      await expect(repo.delete('note-1', 'user-1')).resolves.toBe(true);
      expect(mockPrisma.note.deleteMany).toHaveBeenCalledWith({
        where: { id: 'note-1', userId: 'user-1' },
      });

      mockPrisma.note.deleteMany.mockResolvedValue({ count: 0 });
      await expect(repo.delete('note-1', 'user-1')).resolves.toBe(false);
    });
  });

  describe('findAllByUser()', () => {
    it('filters by concept through the join table', async () => {
      mockPrisma.note.findMany.mockResolvedValue([]);

      await repo.findAllByUser('user-1', { conceptId: 'c1' });

      expect(mockPrisma.note.findMany.mock.calls[0]![0].where).toEqual({
        userId: 'user-1',
        concepts: { some: { conceptId: 'c1' } },
      });
    });
  });
});
