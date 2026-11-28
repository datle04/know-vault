import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import {
  HighlightCreateResult,
  IHighlightRepository,
} from '../../domain/highlight/highlight.repository.js';
import { Highlight } from '../../domain/highlight/highlight.entity.js';

@Injectable()
export class PrismaHighlightRepository implements IHighlightRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    highlight: Highlight,
    userId: string,
  ): Promise<HighlightCreateResult> {
    // One query serves as both the ownership check and the source of content.
    const article = await this.prisma.article.findFirst({
      where: { id: highlight.articleId, userId },
      select: { content: true },
    });
    if (!article) return { ok: false, reason: 'ARTICLE_NOT_FOUND' };

    if (!highlight.matchesContent(article.content)) {
      return { ok: false, reason: 'ANCHOR_MISMATCH' };
    }

    // Overlap uses the domain predicate so the half-open rule lives in one place.
    const existing = await this.findAllByArticle(highlight.articleId, userId);
    if (existing.some((h) => h.overlaps(highlight))) {
      return { ok: false, reason: 'OVERLAPS_EXISTING' };
    }

    await this.prisma.highlight.create({
      data: {
        id: highlight.id,
        articleId: highlight.articleId,
        startPos: highlight.startPos,
        endPos: highlight.endPos,
        text: highlight.text,
        color: highlight.color,
      },
    });

    return { ok: true };
  }

  async findAllByArticle(
    articleId: string,
    userId: string,
  ): Promise<Highlight[]> {
    const records = await this.prisma.highlight.findMany({
      where: { articleId, article: { userId } },
      orderBy: { startPos: 'asc' },
    });
    return records.map((r) => this.toDomain(r));
  }

  async delete(id: string, userId: string): Promise<boolean> {
    // Highlight has no userId; ownership runs through its article.
    const result = await this.prisma.highlight.deleteMany({
      where: { id, article: { userId } },
    });
    return result.count > 0;
  }

  private toDomain(record: {
    id: string;
    articleId: string;
    startPos: number;
    endPos: number;
    text: string;
    color: string;
    createdAt: Date;
  }): Highlight {
    return Highlight.reconstitute({
      id: record.id,
      articleId: record.articleId,
      startPos: record.startPos,
      endPos: record.endPos,
      text: record.text,
      color: record.color,
      createdAt: record.createdAt,
    });
  }
}
