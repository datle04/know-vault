import {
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
import { FtsRetriever } from '@/common/retrieval/fts.retriever.js';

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
    private readonly fts: FtsRetriever,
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

    // Approach B (fire-and-forget)
    this.processor.process(article.id, userId).catch((err: unknown) => {
      this.logger.error(`Background processing failed for ${article.id}`, err);
    });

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
    const { page = 1, limit = 20, search } = query;
    const offset = (page - 1) * limit;

    if (search) {
      return this.searchFTS(userId, search, limit, offset);
    }

    const [articles, total] = await this.prisma.$transaction([
      this.prisma.article.findMany({
        where: { userId },
        orderBy: { savedAt: 'desc' },
        take: limit,
        select: this.articleSelect(),
        skip: offset,
      }),
      this.prisma.article.count({ where: { userId } }),
    ]);

    return { articles, total, page, limit };
  }

  // Exploration 1 - Approach A: PostgreSQL Full-Text Search
  // private async searchFTS(
  //   userId: string,
  //   query: string,
  //   limit: number,
  //   offset: number,
  // ) {
  //   const articles = await this.prisma.$queryRaw<ArticleRecord[]>`
  //           SELECT id, "userId", url, "urlHash", title, author, "siteName",
  //               "savedAt", status, "wordCount", "readingTimeMin", language, "processedAt"
  //           FROM "Article"
  //           WHERE "userId" = ${userId}
  //               AND to_tsvector('english', title || ' ' || content)
  //                   @@ plainto_tsquery('english', ${query})
  //               ORDER BY ts_rank(
  //                   to_tsvector ('english', title || ' ' || content),
  //                   plainto_tsquery('english', ${query})
  //               ) DESC
  //               LIMIT ${limit} OFFSET ${offset}
  //       `;

  //   const total = await this.prisma.$queryRaw<[{ count: bigint }]>`
  //           SELECT COUNT(*) as count FROM "Article"
  //           WHERE "userId" = ${userId}
  //               AND to_tsvector('english', title || ' ' || content)
  //                   @@ plainto_tsquery('english', ${query})
  //       `;

  //   return {
  //     articles,
  //     total: Number(total[0]?.count ?? 0),
  //     page: Math.floor(offset / limit) + 1,
  //     limit,
  //   };
  // }

  // Exploration 1 - Approach A. The query itself lives in FtsRetriever so the
  // benchmark measures this exact code path.
  private async searchFTS(
    userId: string,
    query: string,
    limit: number,
    offset: number,
  ) {
    const [hits, total] = await Promise.all([
      this.fts.retrieve({ query, userId, limit, offset }),
      this.fts.count({ query, userId }),
    ]);

    const page = Math.floor(offset / limit) + 1;
    if (hits.length === 0) return { articles: [], total, page, limit };

    const rows = await this.prisma.article.findMany({
      where: { id: { in: hits.map((h) => h.id) } },
      select: this.articleSelect(),
    });

    // findMany does not preserve ts_rank order, so reapply the retriever's.
    const byId = new Map(rows.map((r) => [r.id, r]));
    const articles = hits.flatMap((h) => {
      const row = byId.get(h.id);
      return row ? [row] : [];
    });

    return { articles, total, page, limit };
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
}
