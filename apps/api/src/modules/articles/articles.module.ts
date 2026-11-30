import { Module } from '@nestjs/common';
import { ArticlesController } from './articles.controller.js';
import { ArticlesService } from './articles.service.js';
import { ArticleProcessorService } from './article-processor.service.js';
import { AiModule } from '../ai/providers/ai.module.js';
import { ARTICLE_REPOSITORY } from '../../domain/article/article.repository.js';
import { PrismaArticleRepository } from '../../infrastructure/persistence/prisma-article.repository.js';
import { ConceptsModule } from '../concepts/concepts.module.js';
import { HighlightsModule } from '../highlights/highlights.module.js';
import { FtsRetriever } from '@/common/retrieval/fts.retriever.js';

@Module({
  imports: [AiModule, ConceptsModule, HighlightsModule],
  controllers: [ArticlesController],
  providers: [
    ArticlesService,
    ArticleProcessorService,
    FtsRetriever,
    // Bind the domain interface to its Prisma implementation (Exploration 4-B).
    { provide: ARTICLE_REPOSITORY, useClass: PrismaArticleRepository },
  ],
  exports: [ArticleProcessorService],
})
export class ArticlesModule {}
