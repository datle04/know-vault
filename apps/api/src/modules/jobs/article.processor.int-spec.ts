import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
  inject,
} from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { BullModule, getQueueToken } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { ArticleProcessorService } from '../articles/article-processor.service.js';
import { ArticleProcessor } from './article.processor.js';
import { ARTICLE_PROCESSING_QUEUE } from './article-processing.queue.js';

const ARTICLE = 'article-1';
const USER = 'user-1';

/** Backoff is 5 s in production; a test cannot wait three of those. */
const FAST_RETRY = { attempts: 3, backoff: { type: 'fixed', delay: 10 } };

async function waitFor(
  predicate: () => boolean,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

describe('ArticleProcessor consumes the queue', () => {
  let module: TestingModule;
  let queue: Queue;
  const pipeline = { process: vi.fn() };

  beforeEach(async () => {
    pipeline.process.mockReset();
    pipeline.process.mockResolvedValue(undefined);

    module = await Test.createTestingModule({
      imports: [
        BullModule.forRoot({
          connection: {
            url: inject('redisUrl'),
            maxRetriesPerRequest: null,
          },
        }),
        BullModule.registerQueue({ name: ARTICLE_PROCESSING_QUEUE }),
      ],
      providers: [
        ArticleProcessor,
        { provide: ArticleProcessorService, useValue: pipeline },
      ],
    }).compile();

    // The worker is created in onModuleInit, so compile() alone is not enough.
    await module.init();
    queue = module.get<Queue>(getQueueToken(ARTICLE_PROCESSING_QUEUE));
  });

  afterEach(async () => {
    await queue.obliterate({ force: true });
    await module.close();
  });

  it('runs the pipeline with the job payload', async () => {
    await queue.add('process-article', { articleId: ARTICLE, userId: USER });

    await waitFor(() => pipeline.process.mock.calls.length > 0);
    expect(pipeline.process).toHaveBeenCalledWith(ARTICLE, USER);
  }, 20_000);

  it('retries a failing job, so the pipeline runs again', async () => {
    pipeline.process
      .mockRejectedValueOnce(new Error('gemini 503'))
      .mockRejectedValueOnce(new Error('gemini 503'))
      .mockResolvedValueOnce(undefined);

    await queue.add(
      'process-article',
      { articleId: ARTICLE, userId: USER },
      FAST_RETRY,
    );

    await waitFor(() => pipeline.process.mock.calls.length === 3);
    expect(pipeline.process).toHaveBeenCalledTimes(3);
  }, 20_000);

  it('drops a second job carrying the same jobId', async () => {
    await queue.pause();

    await queue.add(
      'process-article',
      { articleId: ARTICLE, userId: USER },
      { jobId: ARTICLE },
    );
    await queue.add(
      'process-article',
      { articleId: ARTICLE, userId: USER },
      { jobId: ARTICLE },
    );

    expect(await queue.getWaitingCount()).toBe(1);
    await queue.resume();
  }, 20_000);
});
