import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ArticleProcessorService } from '../articles/article-processor.service.js';
import {
  ARTICLE_PROCESSING_QUEUE,
  type ProcessArticleJob,
} from './article-processing.queue.js';

@Processor(ARTICLE_PROCESSING_QUEUE, {
  // One at a time: the pipeline is bounded by Gemini's rate limit, not by CPU.
  concurrency: 1,
  // Idle polling cost on Upstash free is set by these two. See ADR-0022.
  drainDelay: 300,
  stalledInterval: 300_000,
  // Headroom over the AI calls; BullMQ renews the lock while the job runs.
  lockDuration: 60_000,
})
export class ArticleProcessor extends WorkerHost {
  private readonly logger = new Logger(ArticleProcessor.name);

  constructor(private readonly processor: ArticleProcessorService) {
    super();
  }

  async process(job: Job<ProcessArticleJob>): Promise<void> {
    const { articleId, userId } = job.data;
    this.logger.log(`Job ${job.id} attempt ${job.attemptsMade + 1}`);
    await this.processor.process(articleId, userId);
  }
}
