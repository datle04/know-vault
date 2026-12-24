import { Logger, Module } from '@nestjs/common';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { ArticleProcessorService } from './article-processor.service.js';
import { AiModule } from '../ai/providers/ai.module.js';
import {
  CACHED_EMBEDDING_PROVIDER,
  type AIProvider,
} from '../ai/providers/ai-provider.interface.js';
import { ARTICLE_REPOSITORY } from '../../domain/article/article.repository.js';
import { PrismaArticleRepository } from '../../infrastructure/persistence/prisma-article.repository.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { ConceptsModule } from '../concepts/concepts.module.js';
import { HighlightsModule } from '../highlights/highlights.module.js';
import { FtsRetriever } from '@/common/retrieval/fts.retriever.js';
import { VectorRetriever } from '@/common/retrieval/vector.retriever.js';
import { HybridRetriever } from '@/common/retrieval/hybrid.retriever.js';
import { SEARCH_RETRIEVER } from '@/common/retrieval/retriever.js';
import { BullModule } from '@nestjs/bullmq';
import { ARTICLE_PROCESSING_QUEUE } from '../jobs/article-processing.queue.js';

/** The configuration Exploration 1 measured best. ADR-0018. */
const RRF_K = 10;
const RRF_WEIGHTS = [1, 4] as const;

@Module({
  imports: [
    AiModule,
    ConceptsModule,
    HighlightsModule,
    BullModule.registerQueue({ name: ARTICLE_PROCESSING_QUEUE }),
  ],
  controllers: [ArticlesController],
  providers: [
    ArticlesService,
    ArticleProcessorService,
    {
      provide: SEARCH_RETRIEVER,
      useFactory: (prisma: PrismaService, embedder: AIProvider) =>
        new HybridRetriever(
          // 'any' mode: 'all' returned zero rows for 20 of 48 benchmark queries.
          new FtsRetriever(prisma, 'any'),
          // 'exact', not 'ann': indistinguishable here, and 'ann' cannot keep
          // the HNSW index while filtering by userId.
          new VectorRetriever(prisma, 'exact', embedder),
          RRF_K,
          RRF_WEIGHTS,
          new Logger(HybridRetriever.name),
        ),
      inject: [PrismaService, CACHED_EMBEDDING_PROVIDER],
    },
    // Bind the domain interface to its Prisma implementation (Exploration 4-B).
    { provide: ARTICLE_REPOSITORY, useClass: PrismaArticleRepository },
  ],
  exports: [ArticleProcessorService, SEARCH_RETRIEVER, BullModule],
})
export class ArticlesModule {}
