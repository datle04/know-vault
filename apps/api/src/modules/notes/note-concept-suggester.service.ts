import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CACHED_EMBEDDING_PROVIDER,
  type AIProvider,
} from '../ai/providers/ai-provider.interface.js';
import {
  CONCEPT_REPOSITORY,
  IConceptRepository,
} from '../../domain/concept/concept.repository.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';

/** How many concepts one note may be tagged with automatically. */
const MAX_SUGGESTIONS = 3;

/** gemini-embedding-001 caps input at 2048 tokens; notes allow 50k characters. */
const MAX_EMBED_CHARS = 4_000;

@Injectable()
export class NoteConceptSuggester {
  private readonly logger = new Logger(NoteConceptSuggester.name);

  constructor(
    @Inject(CACHED_EMBEDDING_PROVIDER)
    private readonly embedder: AIProvider,
    @Inject(CONCEPT_REPOSITORY)
    private readonly concepts: IConceptRepository,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Concept ids closest to the note, preferring its own article's concepts.
   * Returns [] on any failure: a suggestion is never worth failing a note the
   * user already wrote.
   */
  async suggest(
    content: string,
    userId: string,
    articleId: string | null,
  ): Promise<string[]> {
    try {
      const result = await this.embedder.generateEmbedding(
        content.slice(0, MAX_EMBED_CHARS),
      );

      await this.prisma.aICallLog.create({
        data: {
          userId,
          provider: this.embedder.name,
          operation: 'embed_note',
          inputTokens: result.inputTokens,
          outputTokens: 0,
          costUsd: result.costUsd,
          latencyMs: result.latencyMs,
          success: true,
        },
      });

      const scoped = articleId
        ? await this.concepts.findNearestToVector(result.embedding, userId, {
            articleId,
            limit: MAX_SUGGESTIONS,
          })
        : [];

      // Widening to every concept only when the article offered none keeps a
      // note on an article anchored to what that article is about.
      const matches =
        scoped.length > 0
          ? scoped
          : await this.concepts.findNearestToVector(result.embedding, userId, {
              limit: MAX_SUGGESTIONS,
            });

      return matches.map((m) => m.id);
    } catch (err) {
      // The note content is the user's writing and never goes into a log.
      this.logger.error('Failed to suggest concepts for a note', err);
      return [];
    }
  }
}
