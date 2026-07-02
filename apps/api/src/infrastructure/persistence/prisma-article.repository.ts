import { Injectable } from '@nestjs/common';
import {
  Prisma,
  Article as PrismaArticle,
  ArticleStatus as PrismaArticleStatus,
} from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import { IArticleRepository } from '../../domain/article/article.repository.js';
import { Article } from '../../domain/article/article.entity.js';
import { ArticleStatus } from '../../domain/article/article-status.vo.js';
import { ArticleUrl } from '../../domain/article/article-url.vo.js';

@Injectable()
export class PrismaArticleRepository implements IArticleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<Article | null> {
    const record = await this.prisma.article.findUnique({ where: { id } });
    return record ? this.toDomain(record) : null;
  }

  async findByUrlHash(
    userId: string,
    urlHash: string,
  ): Promise<Article | null> {
    const record = await this.prisma.article.findUnique({
      where: { userId_urlHash: { userId, urlHash } },
    });
    return record ? this.toDomain(record) : null;
  }

  async save(article: Article): Promise<void> {
    // PR-2 scope: ArticlesService only creates new articles
    // Updates (during processing) still go through the processor - see ADR-0006
    await this.prisma.article.create({ data: this.toPersistence(article) });
  }

  async delete(id: string): Promise<void> {
    await this.prisma.article.delete({ where: { id } });
  }

  // Mappers: the only place that knows both shapes
  private toDomain(record: PrismaArticle): Article {
    return Article.reconstitute({
      id: record.id,
      userId: record.userId,
      url: ArticleUrl.create(record.url),
      title: record.title,
      author: record.author,
      siteName: record.siteName,
      publishedAt: record.publishedAt,
      savedAt: record.savedAt,
      content: record.content,
      contentHash: record.contentHash,
      wordCount: record.wordCount,
      readingTimeMin: record.readingTimeMin,
      language: record.language,
      languageConfidence: record.languageConfidence,
      languageDetectedBy: record.languageDetectedBy,
      status: ArticleStatus.from(record.status),
      processedAt: record.processedAt,
      processingError: record.processingError,
      aiCost: record.aiCost,
    });
  }

  private toPersistence(article: Article): Prisma.ArticleUncheckedCreateInput {
    return {
      id: article.id,
      userId: article.userId,
      url: article.url.toString(),
      urlHash: article.url.hash,
      title: article.title,
      author: article.author,
      siteName: article.siteName,
      publishedAt: article.publishedAt,
      savedAt: article.savedAt,
      content: article.content,
      contentHash: article.contentHash,
      wordCount: article.wordCount,
      readingTimeMin: article.readingTimeMin,
      language: article.language,
      languageConfidence: article.languageConfidence,
      languageDetectedBy: article.languageDetectedBy,
      status: article.status.toString() as PrismaArticleStatus,
      processedAt: article.processedAt,
      processingError: article.processingError,
      aiCost: article.aiCost,
    };
  }
}
