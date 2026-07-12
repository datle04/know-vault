import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import request from 'supertest';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';

const mockService = {
  getQueue: vi.fn(),
  attempt: vi.fn(),
  evaluate: vi.fn(),
};

describe('ReviewsController (intergration)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    vi.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [ReviewsController],
      providers: [{ provide: ReviewsService, useValue: mockService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          req.user = { id: 'user-1', email: 'test@example.com' };
          return true;
        },
      })
      .compile();

    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GET /reviews/queue', () => {
    it('returns the queue for the authenticated user (default limit 20)', async () => {
      mockService.getQueue.mockResolvedValue({ reviews: [], count: 0 });

      const res = await request(app.getHttpServer())
        .get('/reviews/queue')
        .expect(200);

      expect(res.body).toEqual({ reviews: [], count: 0 });
      expect(mockService.getQueue).toHaveBeenCalledWith('user-1', 20);
    });
  });

  describe('POST /reviews/:questionId/attempt', () => {
    it('accepts a valid attempt', async () => {
      mockService.attempt.mockResolvedValue({
        nextReviewAt: new Date('2026-02-01').toISOString(),
        interval: 1,
        repetitions: 1,
        easinessFactor: 2.6,
      });

      await request(app.getHttpServer())
        .post('/reviews/question-id/attempt')
        .send({ quality: 5, userAnswer: 'my answer' })
        .expect(201);

      expect(mockService.attempt).toHaveBeenCalledWith(
        'question-id',
        'user-1',
        { quality: 5, userAnswer: 'my answer' },
      );
    });

    it('rejects an out-of-range quality', async () => {
      await request(app.getHttpServer())
        .post('/reviews/question-id/attempt')
        .send({ quality: 9 })
        .expect(400);

      expect(mockService.attempt).not.toHaveBeenCalled();
    });

    it('rejects a missing quality', async () => {
      await request(app.getHttpServer())
        .post('/reviews/question-id/attempt')
        .send({})
        .expect(400);
    });
  });

  describe('POST /reviews/:questionId/evaluate', () => {
    it('accepts a free-text answer and returns the AI evaluation', async () => {
      mockService.evaluate.mockResolvedValue({
        evaluation: { quality: 4, correct: true, feedback: 'Close' },
        nextReviewAt: new Date('2026-02-01').toISOString(),
        interval: 1,
        repetitions: 1,
        easinessFactor: 2.6,
      });

      const res = await request(app.getHttpServer())
        .post('/reviews/question-id/evaluate')
        .send({ userAnswer: 'a closure remembers its scope' })
        .expect(201);

      expect(res.body.evaluation).toEqual({
        quality: 4,
        correct: true,
        feedback: 'Close',
      });
      expect(mockService.evaluate).toHaveBeenCalledWith(
        'question-id',
        'user-1',
        { userAnswer: 'a closure remembers its scope' },
      );
    });

    it('rejects an empty answer', async () => {
      await request(app.getHttpServer())
        .post('/reviews/question-id/evaluate')
        .send({ userAnswer: '' })
        .expect(400);

      expect(mockService.evaluate).not.toHaveBeenCalled();
    });

    it('rejects a missing answer', async () => {
      await request(app.getHttpServer())
        .post('/reviews/question-id/evaluate')
        .send({})
        .expect(400);
    });
  });
});
