import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ArticlesService } from './articles.service.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ArticleProcessorService } from './article-processor.service.js';
import { ARTICLE_REPOSITORY } from '../../domain/article/article.repository.js';
import { Article } from '../../domain/article/article.entity.js';
import { ArticleUrl } from '../../domain/article/article-url.vo.js';
import { ArticleStatus } from '../../domain/article/article-status.vo.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { HIGHLIGHT_REPOSITORY } from '../../domain/highlight/highlight.repository.js';
import { SEARCH_RETRIEVER } from '@/common/retrieval/retriever.js';
import { getQueueToken } from '@nestjs/bullmq';
import {
  ARTICLE_PROCESSING_QUEUE,
  PROCESS_ARTICLE_JOB_OPTIONS,
} from '../jobs/article-processing.queue.js';

const makeArticle = (
  overrides: {
    userId?: string;
    id?: string;
    status?: ArticleStatus;
    processingError?: string | null;
  } = {},
) =>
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
    status: overrides.status ?? ArticleStatus.PENDING,
    processedAt: null,
    processingError: overrides.processingError ?? null,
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

const mockRetriever = {
  name: 'hybrid-k10-w1:4',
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

const mockQueue = {
  add: vi.fn(),
  getJob: vi.fn(),
  remove: vi.fn(),
};

describe('ArticlesService', () => {
  let service: ArticlesService;

  beforeEach(async () => {
    vi.resetAllMocks();
    mockProcessor.process.mockResolvedValue(undefined);
    mockRepo.save.mockResolvedValue(undefined);
    mockRepo.delete.mockResolvedValue(undefined);
    mockHighlightRepo.findAllByArticle.mockResolvedValue([]);
    mockRetriever.retrieve.mockResolvedValue([]);
    mockRetriever.count.mockResolvedValue(0);
    mockQueue.add.mockResolvedValue({ id: 'job-id' });
    mockQueue.getJob.mockResolvedValue(null);
    mockQueue.remove.mockResolvedValue(1);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ArticlesService,
        { provide: ARTICLE_REPOSITORY, useValue: mockRepo },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ArticleProcessorService, useValue: mockProcessor },
        { provide: CONCEPT_REPOSITORY, useValue: mockConceptRepo },
        { provide: HIGHLIGHT_REPOSITORY, useValue: mockHighlightRepo },
        { provide: SEARCH_RETRIEVER, useValue: mockRetriever },
        {
          provide: getQueueToken(ARTICLE_PROCESSING_QUEUE),
          useValue: mockQueue,
        },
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

    it('creates a new article and enqueues processing', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(null);

      const result = await service.save(dto, 'user-id');

      expect(mockRepo.save).toHaveBeenCalledOnce();
      expect(mockQueue.add).toHaveBeenCalledWith(
        'process-article',
        { articleId: result.id, userId: 'user-id' },
        { ...PROCESS_ARTICLE_JOB_OPTIONS, jobId: result.id },
      );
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

    it('keys the job by article id so a duplicate enqueue is dropped', async () => {
      mockRepo.findByUrlHash.mockResolvedValue(null);

      const result = await service.save(dto, 'user-id');

      expect(mockQueue.add).toHaveBeenCalledWith(
        'process-article',
        expect.anything(),
        expect.objectContaining({ jobId: result.id, attempts: 3 }),
      );
    });
  });

  describe('reprocess()', () => {
    it('throws NotFoundException when the article does not exist', async () => {
      mockRepo.findById.mockResolvedValue(null);

      await expect(service.reprocess('missing', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it("hides another user's article behind the same 404", async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({ userId: 'someone-else' }),
      );

      await expect(service.reprocess('article-id', 'user-id')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('refuses an article that already succeeded', async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({ status: ArticleStatus.PROCESSED }),
      );

      await expect(service.reprocess('article-id', 'user-id')).rejects.toThrow(
        ConflictException,
      );
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('resets status and clears the stored error before enqueuing', async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({
          status: ArticleStatus.FAILED,
          processingError: '503 UNAVAILABLE',
        }),
      );

      await service.reprocess('article-id', 'user-id');

      const saved = mockRepo.save.mock.lastCall?.[0] as Article;
      expect(saved.status.toString()).toBe('PENDING');
      expect(saved.processingError).toBeNull();
      expect(mockQueue.add).toHaveBeenCalledWith(
        'process-article',
        { articleId: 'article-id', userId: 'user-id' },
        { ...PROCESS_ARTICLE_JOB_OPTIONS, jobId: 'article-id' },
      );
    });

    // removeOnFail keeps the failed job, and jobId is the article id, so
    // without this removal add() is deduplicated against it and does nothing.
    it('removes the retained failed job before enqueuing a new one', async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({ status: ArticleStatus.FAILED }),
      );
      mockQueue.getJob.mockResolvedValue({ id: 'article-id' });

      await service.reprocess('article-id', 'user-id');

      expect(mockQueue.remove).toHaveBeenCalledWith('article-id');
      expect(mockQueue.add).toHaveBeenCalledOnce();
    });

    it('refuses while a job is still running, and changes nothing', async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({ status: ArticleStatus.PROCESSING }),
      );
      mockQueue.getJob.mockResolvedValue({ id: 'article-id' });
      // remove() returns 0 only when the job is locked.
      mockQueue.remove.mockResolvedValue(0);

      await expect(service.reprocess('article-id', 'user-id')).rejects.toThrow(
        ConflictException,
      );
      expect(mockRepo.save).not.toHaveBeenCalled();
      expect(mockQueue.add).not.toHaveBeenCalled();
    });

    it('retries a crashed PROCESSING article when no job remains', async () => {
      mockRepo.findById.mockResolvedValue(
        makeArticle({ status: ArticleStatus.PROCESSING }),
      );

      await service.reprocess('article-id', 'user-id');

      expect(mockQueue.remove).not.toHaveBeenCalled();
      expect(mockQueue.add).toHaveBeenCalledOnce();
    });
  });

  describe('findAll()', () => {
    beforeEach(() => {
      mockPrisma.$transaction.mockResolvedValue([[], 0]);
    });

    it('returns paginated articles without search', async () => {
      mockPrisma.$transaction.mockResolvedValue([[{ id: 'a' }], 1]);

      const result = await service.findAll('user-id', { page: 1, limit: 20 });

      expect(result.articles).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.hasMore).toBe(false);
      expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
    });

    it('reports hasMore from the count when not searching', async () => {
      mockPrisma.$transaction.mockResolvedValue([
        [{ id: 'a' }, { id: 'b' }],
        5,
      ]);

      const result = await service.findAll('user-id', { page: 1, limit: 2 });

      expect(result.hasMore).toBe(true);
    });

    it('uses the search retriever when a search query is provided', async () => {
      mockRetriever.retrieve.mockResolvedValue([{ id: 'a', score: 0.5 }]);
      mockPrisma.article.findMany.mockResolvedValue([{ id: 'a' }]);

      const result = await service.findAll('user-id', {
        search: 'typescript',
        page: 1,
        limit: 20,
      });

      expect(result.articles).toEqual([{ id: 'a' }]);
      expect(result.hasMore).toBe(false);
      // A fused search has no total, so one extra row answers hasMore and the
      // retriever's own count() is never called (ADR-0018).
      expect(result.total).toBeUndefined();
      expect(mockRetriever.retrieve).toHaveBeenCalledWith({
        query: 'typescript',
        userId: 'user-id',
        limit: 21,
        offset: 0,
      });
      expect(mockRetriever.count).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });

    it('reports hasMore from the extra row without returning it', async () => {
      mockRetriever.retrieve.mockResolvedValue([
        { id: 'a0', score: 0.9 },
        { id: 'a1', score: 0.8 },
        { id: 'a2', score: 0.7 },
      ]);
      mockPrisma.article.findMany.mockResolvedValue([
        { id: 'a0' },
        { id: 'a1' },
        { id: 'a2' },
      ]);

      const result = await service.findAll('user-id', {
        search: 'gin',
        page: 1,
        limit: 2,
      });

      expect(result.articles.map((a) => a.id)).toEqual(['a0', 'a1']);
      expect(result.hasMore).toBe(true);
    });

    it('reapplies the retriever ranking that findMany does not preserve', async () => {
      mockRetriever.retrieve.mockResolvedValue([
        { id: 'b', score: 0.9 },
        { id: 'a', score: 0.1 },
      ]);
      mockPrisma.article.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

      const result = await service.findAll('user-id', {
        search: 'typescript',
        page: 1,
        limit: 20,
      });

      expect(result.articles.map((a) => a.id)).toEqual(['b', 'a']);
    });

    it('passes the page offset through to the retriever', async () => {
      mockRetriever.retrieve.mockResolvedValue([]);

      await service.findAll('user-id', {
        search: 'gin',
        page: 3,
        limit: 20,
      });

      expect(mockRetriever.retrieve).toHaveBeenCalledWith({
        query: 'gin',
        userId: 'user-id',
        limit: 21,
        offset: 40,
      });
    });

    it('skips the row fetch when nothing matched', async () => {
      const result = await service.findAll('user-id', {
        search: 'nothing',
        page: 1,
        limit: 20,
      });

      expect(result.articles).toEqual([]);
      expect(result.hasMore).toBe(false);
      expect(result.total).toBeUndefined();
      expect(mockPrisma.article.findMany).not.toHaveBeenCalled();
    });

    it('filters by status when one is given', async () => {
      await service.findAll('user-id', {
        status: 'FAILED',
        page: 1,
        limit: 20,
      });

      const where = { userId: 'user-id', status: 'FAILED' };
      expect(mockPrisma.article.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where }),
      );
      expect(mockPrisma.article.count).toHaveBeenCalledWith({ where });
    });

    // Filtering a fused ranking after the fact would break both the order and
    // hasMore, so the combination is refused instead of silently ignored.
    it('rejects status combined with search', async () => {
      await expect(
        service.findAll('user-id', {
          search: 'postgres',
          status: 'FAILED',
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockRetriever.retrieve).not.toHaveBeenCalled();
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
