import { Inject, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import {
  AIProvider,
  AI_GENERATION_PROVIDER,
  AI_EMBEDDING_PROVIDER,
} from '../ai/providers/ai-provider.interface.js';
import { extractConceptsV1 } from '../ai/prompt-templates/extract-concept.v1.js';
import { generateQuestionsV1 } from '../ai/prompt-templates/generate-questions.v1.js';
import { ConceptEmbeddingService } from '../concepts/concept-embedding.service.js';
import { chunkContent } from '../../common/content/chunk-content.js';

@Injectable()
export class ArticleProcessorService {
  private readonly logger = new Logger(ArticleProcessorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly conceptEmbedder: ConceptEmbeddingService,
    @Inject(AI_GENERATION_PROVIDER) private readonly generator: AIProvider,
    @Inject(AI_EMBEDDING_PROVIDER) private readonly embedder: AIProvider,
  ) {}

  async process(articleId: string, userId: string): Promise<void> {
    this.logger.log(`Processing article ${articleId}`);
    const startedAt = Date.now();
    let totalCost = 0;

    await this.prisma.article.update({
      where: { id: articleId },
      data: { status: 'PROCESSING' },
    });

    try {
      const article = await this.prisma.article.findUniqueOrThrow({
        where: { id: articleId },
      });

      // Stage 2: Chunking — upsert by (articleId, order) so a chunk whose text
      // did not change keeps its embedding across a reprocess.
      const chunks = chunkContent(article.content);
      const existingChunks = await this.prisma.articleChunk.findMany({
        where: { articleId },
        select: { order: true, content: true },
      });
      const contentByOrder = new Map(
        existingChunks.map((c) => [c.order, c.content]),
      );

      const changed = chunks
        .map((content, order) => ({ content, order }))
        .filter(({ content, order }) => contentByOrder.get(order) !== content);

      await this.prisma.$transaction([
        ...changed.flatMap(({ content, order }) => [
          this.prisma.articleChunk.upsert({
            where: { articleId_order: { articleId, order } },
            update: { content, tokenCount: content.split(/\s+/).length },
            create: {
              articleId,
              order,
              content,
              tokenCount: content.split(/\s+/).length,
            },
          }),
          // Prisma cannot write an Unsupported("vector") column, so clear it raw.
          this.prisma.$executeRaw`
            UPDATE "ArticleChunk" SET embedding = NULL
            WHERE "articleId" = ${articleId} AND "order" = ${order}
          `,
        ]),
        this.prisma.articleChunk.deleteMany({
          where: { articleId, order: { gte: chunks.length } },
        }),
      ]);
      this.logger.log(
        `Stage 2 done: ${chunks.length} chunks, ${changed.length} changed`,
      );

      // Stage 3: Embedding — only chunks still missing one. Prisma cannot filter
      // on an Unsupported column, hence the raw select.
      const pendingChunks = await this.prisma.$queryRaw<
        { id: string; content: string }[]
      >`
        SELECT id, content FROM "ArticleChunk"
        WHERE "articleId" = ${articleId} AND embedding IS NULL
        ORDER BY "order" ASC
      `;

      for (const chunk of pendingChunks) {
        const result = await this.embedder.generateEmbedding(chunk.content);
        totalCost += result.costUsd;

        await this.prisma.$executeRaw`
                    UPDATE "ArticleChunk"
                    SET embedding = ${`[${result.embedding.join(',')}]`}::vector
                    WHERE id = ${chunk.id}
                `;

        await this.logAICall(
          userId,
          'gemini-embedding',
          'embed_chunk',
          result.inputTokens,
          0,
          result.costUsd,
          result.latencyMs,
          true,
        );
      }

      this.logger.log(`Stage 3 done: ${pendingChunks.length} embeddings`);

      // Stage 4: Concept extraction
      const conceptResult = await this.generator.generateJSON<
        Array<{ name: string; confidence: number }>
      >(
        [
          extractConceptsV1.systemPrompt,
          extractConceptsV1.buildUserPrompt({
            title: article.title,
            content: article.content,
          }),
        ].join('\n\n'),
        { temperature: 0.2 },
      );
      const extractedConcepts = extractConceptsV1.parseResponse(
        JSON.stringify(conceptResult),
      );
      totalCost += 0; // cost tracked inside generateJSON via logger - Phase 8 will add explicit tracking

      const conceptIds: string[] = [];

      for (const extracted of extractedConcepts) {
        const nameSlug = extracted.name.toLowerCase().replace(/\s+/g, '-');

        const concept = await this.prisma.concept.upsert({
          where: { userId_nameSlug: { userId, nameSlug } },
          update: {},
          create: {
            userId,
            name: extracted.name,
            nameSlug,
            description: extracted.description,
          },
        });

        await this.prisma.articleConcept.upsert({
          where: { articleId_conceptId: { articleId, conceptId: concept.id } },
          update: { confidence: extracted.confidence },
          create: {
            articleId,
            conceptId: concept.id,
            confidence: extracted.confidence,
          },
        });

        conceptIds.push(concept.id);
      }

      // Drop links a previous run created that this extraction no longer yields.
      // Guarded: an empty extraction is more likely an AI failure than the truth.
      if (conceptIds.length > 0) {
        await this.prisma.articleConcept.deleteMany({
          where: { articleId, conceptId: { notIn: conceptIds } },
        });
      }

      this.logger.log(`Stage 4 done: ${extractedConcepts.length} concepts`);
      await this.conceptEmbedder.embedArticleConcepts(articleId, userId);
      this.logger.log('Stage 4b done: concept embeddings');

      // Stage 5: Question generation — skipped when questions already exist. A
      // retry must not duplicate them, and must not delete them either: Question
      // cascades to Review and ReviewAttempt, i.e. the user's SM-2 progress.
      const questionCount = await this.prisma.question.count({
        where: { articleId },
      });

      if (questionCount > 0) {
        this.logger.log(`Stage 5 skipped: ${questionCount} questions exist`);
      } else {
        const questions = await this.generator.generateJSON<
          Array<{
            text: string;
            expectedAnswer: string;
            difficulty: string;
            conceptName: string;
          }>
        >(
          [
            generateQuestionsV1.systemPrompt,
            generateQuestionsV1.buildUserPrompt({
              title: article.title,
              content: article.content,
              concepts: extractedConcepts.map((c) => c.name),
            }),
          ].join('\n\n'),
          { temperature: 0.3, maxTokens: 8192 },
        );

        const slugOf = (name: string) =>
          name.toLowerCase().replace(/\s+/g, '-');

        const linkable = await this.prisma.concept.findMany({
          where: {
            userId,
            nameSlug: { in: questions.map((q) => slugOf(q.conceptName)) },
          },
          select: { id: true, nameSlug: true },
        });
        const conceptBySlug = new Map(linkable.map((c) => [c.nameSlug, c.id]));

        // All-or-nothing, so questionCount above is a trustworthy signal.
        await this.prisma.$transaction(
          async (tx) => {
            for (const q of questions) {
              const difficulty = (
                ['EASY', 'MEDIUM', 'HARD'].includes(q.difficulty)
                  ? q.difficulty
                  : 'MEDIUM'
              ) as 'EASY' | 'MEDIUM' | 'HARD';

              const question = await tx.question.create({
                data: {
                  articleId,
                  text: q.text,
                  expectedAnswer: q.expectedAnswer,
                  difficulty,
                },
              });

              await tx.review.create({ data: { questionId: question.id } });

              const conceptId = conceptBySlug.get(slugOf(q.conceptName));
              if (conceptId) {
                await tx.questionConcept.create({
                  data: { questionId: question.id, conceptId },
                });
              }
            }
          },
          { timeout: 15_000 },
        );

        this.logger.log(`Stage 5 done: ${questions.length} questions`);
      }

      await this.prisma.article.update({
        where: { id: articleId },
        data: {
          status: 'PROCESSED',
          processedAt: new Date(),
          aiCost: { increment: totalCost },
        },
      });

      this.logger.log(
        `Article ${articleId} processed in ${Date.now() - startedAt}ms`,
      );
    } catch (error) {
      await this.prisma.article.update({
        where: { id: articleId },
        data: {
          status: 'FAILED',
          processingError:
            error instanceof Error ? error.message : 'Unknown Error',
        },
      });
      throw error;
    }
  }

  private async logAICall(
    userId: string,
    provider: string,
    operation: string,
    inputTokens: number,
    outputTokens: number,
    costUsd: number,
    latencyMs: number,
    success: boolean,
    errorMessage?: string,
  ): Promise<void> {
    await this.prisma.aICallLog.create({
      data: {
        userId,
        provider,
        operation,
        inputTokens,
        outputTokens,
        costUsd,
        latencyMs,
        success,
        errorMessage,
      },
    });
  }
}
