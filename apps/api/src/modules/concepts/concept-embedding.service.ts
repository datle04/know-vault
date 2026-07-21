import { Inject, Injectable, Logger } from '@nestjs/common';
import { AI_EMBEDDING_PROVIDER } from '../ai/providers/ai-provider.interface.js';
import type { AIProvider } from '../ai/providers/ai-provider.interface.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';

@Injectable()
export class ConceptEmbeddingService {
  private readonly logger = new Logger(ConceptEmbeddingService.name);

  constructor(
    @Inject(AI_EMBEDDING_PROVIDER)
    private readonly embedder: AIProvider,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Generate and store the embedding for one concept from its name + description.
   * Embeddings are deterministic and cached forever, so callers should pass only
   * concepts whose embedding is still NULL.
   */
  async embedConcept(
    conceptId: string,
    name: string,
    description: string | null,
    userId: string,
  ): Promise<void> {
    const text = description ? `${name}. ${description}` : name;
    const result = await this.embedder.generateEmbedding(text);

    // Same parameterized ::vector cast the chunk pipeline uses.
    await this.prisma.$executeRaw`
            UPDATE "Concept"
            SET embedding = ${`[${result.embedding.join(',')}]`}::vector
            WHERE id = ${conceptId}
        `;

    await this.prisma.aICallLog.create({
      data: {
        userId,
        provider: this.embedder.name,
        operation: 'embed_concept',
        inputTokens: result.inputTokens,
        outputTokens: 0,
        costUsd: result.costUsd,
        latencyMs: result.latencyMs,
        success: true,
      },
    });
  }

  /** Embed every concept of an article that still lacks an embedding (idempotent). */
  async embedArticleConcepts(articleId: string, userId: string): Promise<void> {
    const pending = await this.prisma.$queryRaw<
      { id: string; name: string; description: string | null }[]
    >`
            SELECT c.id, c.name, c.description
            FROM "Concept" c
            JOIN "ArticleConcept" ac ON ac."conceptId" = c.id
            WHERE ac."articleId" = ${articleId} AND c.embedding IS NULL
        `;

    for (const c of pending) {
      try {
        await this.embedConcept(c.id, c.name, c.description, userId);
      } catch (err) {
        // An embedding failure must not fail article processing.
        this.logger.error(`Failed to embed concept ${c.id}`, err);
      }
    }
  }
}
