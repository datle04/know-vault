import type { JobsOptions } from 'bullmq';

export const ARTICLE_PROCESSING_QUEUE = 'article-processing';

export interface ProcessArticleJob {
  articleId: string;
  userId: string;
}

/** Failures are kept for inspection; completions are capped, not kept forever. */
export const PROCESS_ARTICLE_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { count: 100 },
  removeOnFail: false,
};
