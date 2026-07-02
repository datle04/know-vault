import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaArticleRepository } from './prisma-article.repository.js';
import { PrismaService } from './prisma.service.js';
import { Article } from '../../domain/article/article.entity.js';
import { ArticleUrl } from '../../domain/article/article-url.vo.js';

const dbRecord = {
  id: 'article-id',
  userId: 'user-id',
  url: 'https://example.com/article',
  urlHash: 'hash',
  title: 'Test Article',
  author: 'Jane',
  siteName: 'Example',
  publishedAt: null,
  savedAt: new Date('2026-01-01'),
  content: 'body text',
  contentHash: 'chash',
  wordCount: 2,
  readingTimeMin: 1,
  language: 'en',
  languageConfidence: null,
  languageDetectedBy: null,
  status: 'PENDING',
  processedAt: null,
  processingError: null,
  aiCost: 0,
};

const mockPrisma = {
  article: {
    findUnique: vi.fn(),
    create: vi.fn(),
    delete: vi.fn(),
  },
};

describe('PrismaArticleRepository', () => {
  let repo: PrismaArticleRepository;

  beforeEach(() => {
    vi.resetAllMocks();
    repo = new PrismaArticleRepository(mockPrisma as unknown as PrismaService);
  });

  describe('findById()', () => {
    it('maps a Prisma record to a domain Article (toDomain)', async () => {
      mockPrisma.article.findUnique.mockResolvedValue(dbRecord);

      const article = await repo.findById('article-id');

      expect(article).toBeInstanceOf(Article);
      expect(article?.id).toBe('article-id');
      expect(article?.title).toBe('Test Article');
      expect(article?.status.isPending()).toBe(true);
      expect(article?.url.toString()).toBe('https://example.com/article');
    });

    it('returns null when the record is not found', async () => {
      mockPrisma.article.findUnique.mockResolvedValue(null);
      expect(await repo.findById('missing')).toBeNull();
    });

    it('reconstitutes without emitting domain events', async () => {
      mockPrisma.article.findUnique.mockResolvedValue(dbRecord);
      const article = await repo.findById('article-id');
      expect(article?.pullEvents()).toHaveLength(0);
    });
  });

  describe('findByUrlHash()', () => {
    it('queries by the composite unique key', async () => {
      mockPrisma.article.findUnique.mockResolvedValue(dbRecord);

      await repo.findByUrlHash('user-id', 'hash');

      expect(mockPrisma.article.findUnique).toHaveBeenCalledWith({
        where: { userId_urlHash: { userId: 'user-id', urlHash: 'hash' } },
      });
    });
  });

  describe('save()', () => {
    it('maps a domain Article to a Prisma create payload (toPersistence)', async () => {
      mockPrisma.article.create.mockResolvedValue(dbRecord);

      const article = Article.create({
        id: 'new-id',
        userId: 'user-id',
        url: ArticleUrl.create('https://example.com/new'),
        title: 'New',
        content: 'one two three',
      });

      await repo.save(article);

      expect(mockPrisma.article.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: 'new-id',
          userId: 'user-id',
          url: 'https://example.com/new',
          title: 'New',
          status: 'PENDING',
          wordCount: 3,
        }),
      });
    });
  });

  describe('delete()', () => {
    it('deletes by id', async () => {
      mockPrisma.article.delete.mockResolvedValue(dbRecord);
      await repo.delete('article-id');
      expect(mockPrisma.article.delete).toHaveBeenCalledWith({
        where: { id: 'article-id' },
      });
    });
  });
});
