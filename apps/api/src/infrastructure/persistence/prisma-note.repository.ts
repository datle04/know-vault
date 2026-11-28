import { Injectable } from '@nestjs/common';
import { LinkSource } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  INoteRepository,
  NoteFilters,
  NoteSaveResult,
  NoteSummary,
} from '../../domain/note/note.repository.js';
import { Note } from '../../domain/note/note.entity.js';
import { NoteTagSource } from '../../domain/note/note-tag.js';

/** Shape of the projection query, shared by the list and detail reads. */
const summarySelect = {
  id: true,
  content: true,
  articleId: true,
  highlightId: true,
  createdAt: true,
  updatedAt: true,
  article: { select: { title: true } },
  concepts: {
    select: { source: true, concept: { select: { id: true, name: true } } },
  },
} as const;

@Injectable()
export class PrismaNoteRepository implements INoteRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByIdForUser(id: string, userId: string): Promise<Note | null> {
    const record = await this.prisma.note.findFirst({
      where: { id, userId },
      include: { concepts: { select: { conceptId: true, source: true } } },
    });
    if (!record) return null;

    return Note.reconstitute({
      id: record.id,
      userId: record.userId,
      content: record.content,
      articleId: record.articleId,
      highlightId: record.highlightId,
      tags: record.concepts.map((c) => ({
        conceptId: c.conceptId,
        source: c.source as NoteTagSource,
      })),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }

  async findDetailForUser(
    id: string,
    userId: string,
  ): Promise<NoteSummary | null> {
    const record = await this.prisma.note.findFirst({
      where: { id, userId },
      select: summarySelect,
    });
    return record ? this.toSummary(record) : null;
  }

  async findAllByUser(
    userId: string,
    filters: NoteFilters,
  ): Promise<NoteSummary[]> {
    const records = await this.prisma.note.findMany({
      where: {
        userId,
        ...(filters.articleId ? { articleId: filters.articleId } : {}),
        ...(filters.conceptId
          ? { concepts: { some: { conceptId: filters.conceptId } } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: summarySelect,
    });
    return records.map((r) => this.toSummary(r));
  }

  async save(note: Note, userId: string): Promise<NoteSaveResult> {
    const allowed = await this.referencesBelongToUser(note, userId);
    if (!allowed) return { ok: false, reason: 'FORBIDDEN_REFERENCE' };

    if (note.highlightId !== null) {
      const taken = await this.prisma.note.findFirst({
        where: { highlightId: note.highlightId, id: { not: note.id } },
        select: { id: true },
      });
      if (taken) return { ok: false, reason: 'HIGHLIGHT_ALREADY_ANNOTATED' };
    }

    const tags = note.tags;

    // Tags are replaced wholesale rather than diffed: a note carries a handful
    // of them, so the diff would cost more than it saves.
    await this.prisma.$transaction([
      this.prisma.note.upsert({
        where: { id: note.id },
        // articleId and highlightId are readonly on the entity, so an update
        // never moves a note to another article.
        update: { content: note.content },
        create: {
          id: note.id,
          userId: note.userId,
          content: note.content,
          articleId: note.articleId,
          highlightId: note.highlightId,
        },
      }),
      this.prisma.noteConcept.deleteMany({ where: { noteId: note.id } }),
      this.prisma.noteConcept.createMany({
        data: tags.map((t) => ({
          noteId: note.id,
          conceptId: t.conceptId,
          source: t.source as LinkSource,
        })),
      }),
    ]);

    return { ok: true };
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const result = await this.prisma.note.deleteMany({ where: { id, userId } });
    return result.count > 0;
  }

  /**
   * Every id on a note comes from the request body, so each must be confirmed
   * to be this user's before anything is written (golden rule #3).
   */
  private async referencesBelongToUser(
    note: Note,
    userId: string,
  ): Promise<boolean> {
    if (note.articleId !== null) {
      const owned = await this.prisma.article.count({
        where: { id: note.articleId, userId },
      });
      if (owned !== 1) return false;
    }

    if (note.highlightId !== null) {
      // Highlight has no userId of its own; ownership runs through its article.
      const owned = await this.prisma.highlight.count({
        where: { id: note.highlightId, article: { userId } },
      });
      if (owned !== 1) return false;
    }

    const conceptIds = note.tags.map((t) => t.conceptId);
    if (conceptIds.length > 0) {
      const owned = await this.prisma.concept.count({
        where: { userId, id: { in: conceptIds } },
      });
      if (owned !== conceptIds.length) return false;
    }

    return true;
  }

  private toSummary(record: {
    id: string;
    content: string;
    articleId: string | null;
    highlightId: string | null;
    createdAt: Date;
    updatedAt: Date;
    article: { title: string } | null;
    concepts: { source: LinkSource; concept: { id: string; name: string } }[];
  }): NoteSummary {
    return {
      id: record.id,
      content: record.content,
      articleId: record.articleId,
      articleTitle: record.article?.title ?? null,
      highlightId: record.highlightId,
      concepts: record.concepts.map((c) => ({
        id: c.concept.id,
        name: c.concept.name,
        source: c.source,
      })),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }
}
