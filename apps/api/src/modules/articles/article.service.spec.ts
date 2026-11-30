import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ArticlesService } from './articles.service.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ArticleProcessorService } from './article-processor.service.js';
import { ARTICLE_REPOSITORY } from '../../domain/article/article.repository.js';
import { Article } from '../../domain/article/article.entity.js';
import { ArticleUrl } from '../../domain/article/article-url.vo.js';
import { ArticleStatus } from '../../domain/article/article-status.vo.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { HIGHLIGHT_REPOSITORY } from '../../domain/highlight/highlight.repository.js';
import { FtsRetriever } from '../../common/retrieval/fts.retriever.js';

const makeArticle = (overrides: { userId?: string; id?: string } = {}) =>
  Article.reconstitute({
    id: overrides.id ?? 'article-id',
    userId: overrides.userId ?? 'user-id',
    url: ArticleUrl.create('https://example.com/article'),
    title: 'Test Article',
    author: null,
    siteName: null,
    publishedAt: null,
    savedAt: new Date(),
    content: 'full content',
    contentHash: 'hash',
    wordCount: 2,
    readingTimeMin: 1,
    language: 'en',
    languageConfidence: null,
    languageDetectedBy: null,
    status: ArticleStatus.PENDING,
    processedAt: null,
    processingError: null,
    aiCost: 0,
  });

const mockRepo = {
  findById: vi.fn(),
  findByUrlHash: vi.fn(),
  save: vi.fn(),
  delete: vi.fn(),
};

const mockPrisma = {
  article: { findMany: vi.fn(), count: vi.fn() },
  $transaction: vi.fn(),
  $queryRaw: vi.fn(),
};

const mockProcessor = {
  process: vi.fn().mockResolvedValue(undefined),
};

const mockFts = {
  name: 'fts',
  retrieve: vi.fn(),
  count: vi.fn(),
};

const mockConceptRepo = {
  deleteOrphaned: vi.fn(),
};

const mockHighlightRepo = {
  create: vi.fn(),
  findAllByArticle: vi.fn(),
  delete: vi.fn(),
};

describe('ArticlesService', () => {
  let service: ArticlesService;

  beforeEach(async () => {
    vi.resetAllMocks();
    mockProcessor.process.mockResolvedValue(undefined);
    mockRepo.save.mockResolvedValue(undefined);
    mockRepo.delete.mockResolvedValue(undefined);
    mockHighlightRepo.findAllByArticle.mockResolvedValue([]);
    mockFts.retrieve.mockResolvedValue([]);
    mockFts.count.mockResolvedValue(0);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ArticlesService,
        { provide: ARTICLE_REPOSITORY, useValue: mockRepo },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ArticleProcessorService, useValue: mockProcessor },
        { provide: CONCEPT_REPOSITORY, useValue: mockConceptRepo },
        { provide: HIGHLIGHT_REPOSITORY, useValue: mockHighlightRepo },
        { provide: HIGHLIGHT_REPOSITORY, useValue: mockHighlightRepo },
        { provide: FtsRetriever, useValue: mockFts },
      ],
    }).compile();

    service = module.get<ArticlesService>(ArticlesService);
  });

  describe('save()', () => {
    const dto = {
      url: 'https://example.com/article',
      title: 'Test Article',
      content: 'This is the article content with enough words to count.',
    };

    it('creates a new article and fires background processing', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(null);

      const result = await service.save(dto, 'user-id');

      expect(mockRepo.save).toHaveBeenCalledOnce();
      expect(mockProcessor.process).toHaveBeenCalledWith(result.id, 'user-id');
      expect(result.title).toBe('Test Article');
      expect(result.status).toBe('PENDING');
      expect(result.url).toBe(dto.url);
    });

    it('throws ConflictException if the URL was already saved by the user', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(makeArticle());

      await expect(service.save(dto, 'user-id')).rejects.toThrow(
        ConflictException,
      );
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('computes wordCount from content', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(null);

      const result = await service.save(
        { ...dto, content: 'one two three four five' },
        'user-id',
      );

      expect(result.wordCount).toBe(5);
    });

    it('defaults language to "en"', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(null);
      const result = await service.save(dto, 'user-id');
      expect(result.language).toBe('en');
    });
  });

  describe('findAll()', () => {
    it('returns paginated articles without search', async () => {
      mockPrisma.$transaction.mockResolvedValue([[{ id: 'a' }], 1]);

      const result = await service.findAll('user-id', { page: 1, limit: 20 });

      expect(result.articles).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
    });

    it('uses FTS search when a search query is provided', async () => {
      mockFts.retrieve.mockResolvedValue([{ id: 'a', score: 0.5 }]);
      mockFts.count.mockResolvedValue(1);
      mockPrisma.article.findMany.mockResolvedValue([{ id: 'a' }]);

      const result = await service.findAll('user-id', {
        search: 'typescript',
        page: 1,
        limit: 20,
      });

      expect(result.articles).toEqual([{ id: 'a' }]);
      expect(result.total).toBe(1);
      expect(mockFts.retrieve).toHaveBeenCalledWith({
        query: 'typescript',
        userId: 'user-id',
        limit: 20,
        offset: 0,
      });
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('reapplies the retriever ranking that findMany does not preserve', async () => {
      mockFts.retrieve.mockResolvedValue([
        { id: 'b', score: 0.9 },
        { id: 'a', score: 0.1 },
      ]);
      mockFts.count.mockResolvedValue(2);
      mockPrisma.article.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

      const result = await service.findAll('user-id', {
        search: 'typescript',
        page: 1,
        limit: 20,
      });

      expect(result.articles.map((a) => a.id)).toEqual(['b', 'a']);
    });

    it('skips the row fetch when nothing matched', async () => {
      const result = await service.findAll('user-id', {
        search: 'nothing',
        page: 1,
        limit: 20,
      });

      expect(result.articles).toEqual([]);
      expect(result.total).toBe(0);
      expect(mockPrisma.article.findMany).not.toHaveBeenCalled();
    });
  });

  describe('findOne()', () => {
    it('returns article detail when found and owned by the user', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle());

      const result = await service.findOne('article-id', 'user-id');

      expect(result.id).toBe('article-id');
      expect(result.content).toBe('full content');
    });

    it('throws NotFoundException when not found', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(service.findOne('x', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException when owned by another user', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle({ userId: 'other' }));
      await expect(service.findOne('article-id', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('delete()', () => {
    it('deletes when found and owned by the user', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle());

      await service.delete('article-id', 'user-id');

      expect(mockRepo.delete).toHaveBeenCalledWith('article-id');
    });

    it('throws NotFoundException when not found', async () => {
      mockRepo.findById.mockResolvedValue(null);
      await expect(service.delete('x', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockRepo.delete).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when owned by another user', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle({ userId: 'other' }));
      await expect(service.delete('article-id', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockRepo.delete).not.toHaveBeenCalled();
    });

    it('sweeps orphaned concepts for the owner after deleting', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle());
      mockConceptRepo.deleteOrphaned.mockResolvedValue(3);

      await service.delete('article-id', 'user-id');

      expect(mockConceptRepo.deleteOrphaned).toHaveBeenCalledWith('user-id');
    });

    it('does not sweep when the ownership check fails', async () => {
      mockRepo.findById.mockResolvedValue(makeArticle({ userId: 'other' }));

      await expect(service.delete('article-id', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockConceptRepo.deleteOrphaned).not.toHaveBeenCalled();
    });
  });
});
