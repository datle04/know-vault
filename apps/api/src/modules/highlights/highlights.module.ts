import { Module } from '@nestjs/common';
import { ArticleHighlightsController } from './article-highlights.controller.js';
import { HighlightsController } from './highlights.controller.js';
import { HighlightsService } from './highlights.service.js';
import { HIGHLIGHT_REPOSITORY } from '../../domain/highlight/highlight.repository.js';
import { PrismaHighlightRepository } from '../../infrastructure/persistence/prisma-highlight.repository.js';

@Module({
  controllers: [ArticleHighlightsController, HighlightsController],
  providers: [
    HighlightsService,
    { provide: HIGHLIGHT_REPOSITORY, useClass: PrismaHighlightRepository },
  ],
  exports: [HIGHLIGHT_REPOSITORY], // ArticlesService reads highlights for the detail response
})
export class HighlightsModule {}
