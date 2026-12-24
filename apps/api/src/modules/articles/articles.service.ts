import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createId } from '@paralleldrive/cuid2';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import {
  ARTICLE_REPOSITORY,
  IArticleRepository,
} from '../../domain/article/article.repository.js';
import { Article } from '../../domain/article/article.entity.js';
import { ArticleUrl } from '../../domain/article/article-url.vo.js';
import { SaveArticleDto } from './dto/save-article.dto.js';
import { ListArticlesQueryDto } from './dto/list-articles-query.dto.js';
import { ArticleProcessorService } from './article-processor.service.js';
import {
  CONCEPT_REPOSITORY,
  IConceptRepository,
} from '../../domain/concept/concept.repository.js';
import {
  HIGHLIGHT_REPOSITORY,
  IHighlightRepository,
} from '../../domain/highlight/highlight.repository.js';
import { toHighlightResponse } from '../highlights/highlight-response.js';
import {
  SEARCH_RETRIEVER,
  type Retriever,
} from '@/common/retrieval/retriever.js';
import { InjectQueue } from '@nestjs/bullmq';
import {
  ARTICLE_PROCESSING_QUEUE,
  PROCESS_ARTICLE_JOB_OPTIONS,
  ProcessArticleJob,
} from '../jobs/article-processing.queue.js';
import { Queue } from 'bullmq';

@Injectable()
export class ArticlesService {
  private readonly logger = new Logger(ArticlesService.name);

  constructor(
    @Inject(ARTICLE_REPOSITORY)
    private readonly articles: IArticleRepository,
    @Inject(CONCEPT_REPOSITORY)
    private readonly concepts: IConceptRepository,
    @Inject(HIGHLIGHT_REPOSITORY)
    private readonly highlights: IHighlightRepository,
    // Read-model queries only (list + FTS). Command side goes through the repo
    private readonly prisma: PrismaService,
    private readonly processor: ArticleProcessorService,
    @Inject(SEARCH_RETRIEVER)
    private readonly retriever: Retriever,
    @InjectQueue(ARTICLE_PROCESSING_QUEUE)
    private readonly queue: Queue<ProcessArticleJob>,
  ) {}

  // Command side: repository + domain entity

  async save(dto: SaveArticleDto, userId: string) {
    const url = ArticleUrl.create(dto.url);

    // Dedup: same user + same URL => return existing
    const existing = await this.articles.findByUrlHash(userId, url.hash);

    if (existing) {
      throw new ConflictException({
        errorCode: 'ARTICLE_ALREADY_SAVED',
        context: { id: existing.id },
      });
    }

    const article = await Article.create({
      id: createId(),
      userId,
      url,
      title: dto.title,
      content: dto.content,
      author: dto.author,
      siteName: dto.siteName,
    });

    await this.articles.save(article);

    // Approach C (BullMQ). jobId is the article id, so a duplicate enqueue for
    // an article still in the queue is dropped rather than processed twice.
    await this.queue.add(
      'process-article',
      { articleId: article.id, userId },
      { ...PROCESS_ARTICLE_JOB_OPTIONS, jobId: article.id },
    );

    return this.toSummary(article);
  }

  async findOne(id: string, userId: string) {
    const article = await this.articles.findById(id);

    if (!article || article.userId !== userId) {
      throw new NotFoundException({ errorCode: 'ARTICLE_NOT_FOUND' });
    }

    return await this.toDetail(article);
  }

  async delete(id: string, userId: string) {
    const article = await this.articles.findById(id);

    if (!article || article.userId !== userId) {
      throw new NotFoundException({ errorCode: 'ARTICLE_NOT_FOUND' });
    }

    await this.articles.delete(id);

    // Article delete cascades ArticleConcept and Question, which can orphan
    // concepts. See ADR-0012.
    const removed = await this.concepts.deleteOrphaned(userId);
    if (removed > 0) {
      this.logger.log(
        `Removed ${removed} orphaned concept(s) after deleting article ${id}`,
      );
    }
  }

  // Read side (CQRS-lite): direct Prisma, no entity hydration (see ADR-0006)

  async findAll(userId: string, query: ListArticlesQueryDto) {
    const { page = 1, limit = 20, search, status } = query;
    const offset = (page - 1) * limit;

    if (search) {
      // The retriever ranks by relevance across every status; filtering its
      // output afterwards would break both the ranking and hasMore.
      if (status) {
        throw new BadRequestException({
          errorCode: 'ARTICLE_SEARCH_STATUS_UNSUPPORTED',
        });
      }
      return this.searchArticles(userId, search, limit, offset, page);
    }

    const where = status ? { userId, status } : { userId };

    const [articles, total] = await this.prisma.$transaction([
      this.prisma.article.findMany({
        where,
        orderBy: { savedAt: 'desc' },
        take: limit,
        select: this.articleSelect(),
        skip: offset,
      }),
      this.prisma.article.count({ where }),
    ]);

    return {
      articles,
      total,
      hasMore: offset + articles.length < total,
      page,
      limit,
    };
  }

  // Exploration 1 Approach C. A fused search has no meaningful total — cosine
  // scores every embedded article — so one extra row answers hasMore instead.
  private async searchArticles(
    userId: string,
    query: string,
    limit: number,
    offset: number,
    page: number,
  ) {
    const hits = await this.retriever.retrieve({
      query,
      userId,
      limit: limit + 1,
      offset,
    });

    const hasMore = hits.length > limit;
    const paged = hits.slice(0, limit);
    // `total: undefined` keeps one shape for both branches; JSON drops the key.
    if (paged.length === 0) {
      return { articles: [], total: undefined, hasMore, page, limit };
    }

    const rows = await this.prisma.article.findMany({
      where: { id: { in: paged.map((h) => h.id) } },
      select: this.articleSelect(),
    });

    // findMany does not preserve the retriever's ranking, so reapply it.
    const byId = new Map(rows.map((r) => [r.id, r]));
    const articles = paged.flatMap((h) => {
      const row = byId.get(h.id);
      return row ? [row] : [];
    });

    return { articles, total: undefined, hasMore, page, limit };
  }

  private articleSelect() {
    return {
      id: true,
      userId: true,
      url: true,
      urlHash: true,
      title: true,
      author: true,
      siteName: true,
      savedAt: true,
      status: true,
      wordCount: true,
      readingTimeMin: true,
      language: true,
      processedAt: true,
      processingError: true,
      aiCost: true,
      // content excluded by default - too large for list views
    };
  }

  // Presentation mappers: entity -> plain response (never serialize entities)

  private toSummary(article: Article) {
    return {
      id: article.id,
      userId: article.userId,
      url: article.url.toString(),
      urlHash: article.url.hash,
      title: article.title,
      author: article.author,
      siteName: article.siteName,
      savedAt: article.savedAt,
      status: article.status.toString(),
      wordCount: article.wordCount,
      readingTimeMin: article.readingTimeMin,
      language: article.language,
      processedAt: article.processedAt,
      aiCost: article.aiCost,
    };
  }

  private async toDetail(article: Article) {
    const highlights = await this.highlights.findAllByArticle(
      article.id,
      article.userId,
    );
    return {
      ...this.toSummary(article),
      content: article.content,
      highlights: highlights.map(toHighlightResponse),
    };
  }

  async reprocess(id: string, userId: string) {
    const article = await this.articles.findById(id);

    if (!article || article.userId !== userId) {
      throw new NotFoundException({ errorCode: 'ARTICLE_NOT_FOUND' });
    }

    // Throws when the article is already PROCESSED.
    if (article.status.isProcessed()) {
      throw new ConflictException({ errorCode: 'ARTICLE_ALREADY_PROCESSED' });
    }
    article.markForRetry();

    // removeOnFail keeps the failed job, and jobId is the article id, so
    // add() would be deduplicated against it and silently do nothing.
    const stale = await this.queue.getJob(article.id);
    if (stale) {
      const removed = await this.queue.remove(article.id);
      if (removed === 0) {
        // remove() returns 0 only when the job is locked, i.e. running now.
        throw new ConflictException({
          errorCode: 'ARTICLE_PROCESSING_IN_FLIGHT',
        });
      }
    }

    await this.articles.save(article);

    await this.queue.add(
      'process-article',
      { articleId: article.id, userId },
      { ...PROCESS_ARTICLE_JOB_OPTIONS, jobId: article.id },
    );

    return this.toSummary(article);
  }
}
