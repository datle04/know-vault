import { Module } from '@nestjs/common';
import { ArticlesModule } from '../articles/articles.module.js';
import { ArticleProcessor } from './article.processor.js';

/** The worker runs in the API process: Render's free tier has no worker type. */
@Module({
  imports: [ArticlesModule],
  providers: [ArticleProcessor],
})
export class JobsModule {}
