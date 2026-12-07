import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { FtsHighlighter } from '../../common/retrieval/fts-highlighter.js';
import {
  ARTICLE_FTS,
  CONCEPT_FTS,
  NOTE_FTS,
  type FtsSource,
} from '../../common/retrieval/fts-source.js';
import {
  CONCEPT_SEARCH_RETRIEVER,
  NOTE_SEARCH_RETRIEVER,
  SEARCH_RETRIEVER,
  type RetrievalHit,
  type Retriever,
} from '../../common/retrieval/retriever.js';
import { SearchQueryDto, type SearchType } from './dto/search-query.dto.js';

/** Matches the mode every retriever here runs, so snippets mark what matched. */
const SNIPPET_MODE = 'any' as const;

/** A function, not a shared constant: three groups must not alias one object. */
const empty = () => ({ results: [] as never[], hasMore: false });

/**
 * Results are grouped by type, not fused across types: no judgements exist for
 * ranking an article against a concept. See ADR-0020.
 */
@Injectable()
export class SearchService {
  constructor(
    @Inject(SEARCH_RETRIEVER) private readonly articleRetriever: Retriever,
    @Inject(NOTE_SEARCH_RETRIEVER) private readonly noteRetriever: Retriever,
    @Inject(CONCEPT_SEARCH_RETRIEVER)
    private readonly conceptRetriever: Retriever,
    private readonly prisma: PrismaService,
    private readonly highlighter: FtsHighlighter,
  ) {}

  async search(userId: string, dto: SearchQueryDto) {
    const { q, type = 'all', limit = 10 } = dto;
    const wanted = (candidate: SearchType) =>
      type === 'all' || type === candidate;

    // `limit` applies per type, so type=all returns up to three pages of it.
    const [articles, notes, concepts] = await Promise.all([
      wanted('articles') ? this.searchArticles(userId, q, limit) : undefined,
      wanted('notes') ? this.searchNotes(userId, q, limit) : undefined,
      wanted('concepts') ? this.searchConcepts(userId, q, limit) : undefined,
    ]);

    return {
      query: q,
      ...(articles && { articles }),
      ...(notes && { notes }),
      ...(concepts && { concepts }),
    };
  }

  /** One row past the page answers hasMore, as ADR-0018 established. */
  private async page(
    retriever: Retriever,
    userId: string,
    query: string,
    limit: number,
  ) {
    const hits = await retriever.retrieve({ query, userId, limit: limit + 1 });
    return { hits: hits.slice(0, limit), hasMore: hits.length > limit };
  }

  /** findMany does not preserve the ranked order, so reapply it here. */
  private async decorate<T extends { id: string }>(
    source: FtsSource,
    userId: string,
    query: string,
    hits: RetrievalHit[],
    rows: T[],
  ) {
    const snippets = await this.highlighter.snippets({
      source,
      userId,
      ids: hits.map((hit) => hit.id),
      query,
      mode: SNIPPET_MODE,
    });
    const byId = new Map(rows.map((row) => [row.id, row]));

    return hits.flatMap((hit) => {
      const row = byId.get(hit.id);
      return row
        ? [{ ...row, score: hit.score, snippet: snippets.get(hit.id) ?? '' }]
        : [];
    });
  }

  private async searchArticles(userId: string, query: string, limit: number) {
    const { hits, hasMore } = await this.page(
      this.articleRetriever,
      userId,
      query,
      limit,
    );
    if (hits.length === 0) return empty();

    const rows = await this.prisma.article.findMany({
      where: { id: { in: hits.map((hit) => hit.id) }, userId },
      select: { id: true, title: true, url: true, savedAt: true },
    });
    return {
      results: await this.decorate(ARTICLE_FTS, userId, query, hits, rows),
      hasMore,
    };
  }

  private async searchNotes(userId: string, query: string, limit: number) {
    const { hits, hasMore } = await this.page(
      this.noteRetriever,
      userId,
      query,
      limit,
    );
    if (hits.length === 0) return empty();

    // A note has no title: the parent article identifies it, as NoteCard does.
    const rows = await this.prisma.note.findMany({
      where: { id: { in: hits.map((hit) => hit.id) }, userId },
      select: {
        id: true,
        articleId: true,
        createdAt: true,
        article: { select: { title: true } },
      },
    });
    const flattened = rows.map(({ article, ...note }) => ({
      ...note,
      articleTitle: article?.title ?? null,
    }));
    return {
      results: await this.decorate(NOTE_FTS, userId, query, hits, flattened),
      hasMore,
    };
  }

  private async searchConcepts(userId: string, query: string, limit: number) {
    const { hits, hasMore } = await this.page(
      this.conceptRetriever,
      userId,
      query,
      limit,
    );
    if (hits.length === 0) return empty();

    const rows = await this.prisma.concept.findMany({
      where: { id: { in: hits.map((hit) => hit.id) }, userId },
      select: { id: true, name: true, customColor: true },
    });
    return {
      results: await this.decorate(CONCEPT_FTS, userId, query, hits, rows),
      hasMore,
    };
  }
}
