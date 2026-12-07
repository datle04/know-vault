import { Module } from '@nestjs/common';
import { SearchController } from './search.controller.js';
import { SearchService } from './search.service.js';
import { ArticlesModule } from '../articles/articles.module.js';
import { PrismaService } from '../../infrastructure/persistence/prisma.service.js';
import { FtsRetriever } from '../../common/retrieval/fts.retriever.js';
import { FtsHighlighter } from '../../common/retrieval/fts-highlighter.js';
import { CONCEPT_FTS, NOTE_FTS } from '../../common/retrieval/fts-source.js';
import {
  CONCEPT_SEARCH_RETRIEVER,
  NOTE_SEARCH_RETRIEVER,
} from '../../common/retrieval/retriever.js';

@Module({
  // For SEARCH_RETRIEVER, the measured article configuration (ADR-0018).
  imports: [ArticlesModule],
  controllers: [SearchController],
  providers: [
    SearchService,
    FtsHighlighter,
    {
      // 'any' mode: 'all' returned zero rows for 20 of 48 benchmark queries.
      provide: NOTE_SEARCH_RETRIEVER,
      useFactory: (prisma: PrismaService) =>
        new FtsRetriever(prisma, 'any', NOTE_FTS),
      inject: [PrismaService],
    },
    {
      provide: CONCEPT_SEARCH_RETRIEVER,
      useFactory: (prisma: PrismaService) =>
        new FtsRetriever(prisma, 'any', CONCEPT_FTS),
      inject: [PrismaService],
    },
  ],
})
export class SearchModule {}
