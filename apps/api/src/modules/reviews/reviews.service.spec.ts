import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';
import { REVIEW_REPOSITORY } from '../../domain/review/review.repository.js';
import { Review } from '../../domain/review/review.entity.js';
import { AnswerEvaluationService } from './answer-evaluation.service.js';

const makeReview = () =>
  Review.reconstitute({
    id: 'review-id',
    questionId: 'question-id',
    easinessFactor: 2.5,
    interval: 1,
    repetitions: 0,
    nextReviewAt: new Date('2026-01-01'),
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  });

const mockRepo = {
  findDueByUser: vi.fn(),
  findByQuestionIdForUser: vi.fn(),
  findForEvaluation: vi.fn(),
  save: vi.fn(),
};

const mockEvaluator = { evaluate: vi.fn() };

describe('ReviewsService', () => {
  let service: ReviewsService;

  beforeEach(async () => {
    vi.resetAllMocks();
    mockRepo.save.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewsService,
        { provide: REVIEW_REPOSITORY, useValue: mockRepo },
        { provide: AnswerEvaluationService, useValue: mockEvaluator },
      ],
    }).compile();

    service = module.get<ReviewsService>(ReviewsService);
  });

  describe('getQueue()', () => {
    it('returns due reviews with a count', async () => {
      const due = [
        {
          reviewId: 'r1',
          questionId: 'q1',
          questionText: 'Q?',
          expectedAnswer: 'A',
          difficulty: 'MEDIUM',
          nextReviewAt: new Date('2026-01-01'),
        },
      ];
      mockRepo.findDueByUser.mockResolvedValue(due);

      const result = await service.getQueue('user-id', 20);

      expect(result).toEqual({ reviews: due, count: 1 });
      expect(mockRepo.findDueByUser).toHaveBeenCalledWith(
        'user-id',
        expect.any(Date),
        20,
      );
    });
  });

  describe('attempt()', () => {
    it('records trhe attempt, saves, and returns the new schedule', async () => {
      mockRepo.findByQuestionIdForUser.mockResolvedValue(makeReview());

      const result = await service.attempt('question-id', 'user-id', {
        quality: 5,
      });

      expect(mockRepo.save).toHaveBeenCalledOnce();
      expect(result.repetitions).toBe(1);
      expect(result.easinessFactor).toBeCloseTo(2.6);
      expect(result.nextReviewAt).toBeInstanceOf(Date);
    });

    it('throws NotFoundException when the question is not owned by the user', async () => {
      mockRepo.findByQuestionIdForUser.mockResolvedValue(null);

      await expect(
        service.attempt('question-id', 'user-id', { quality: 5 }),
      ).rejects.toThrow(NotFoundException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });
  });

  describe('evaluate()', () => {
    it('runs AI evaluation, records the attempt with feedback, and saves', async () => {
      const review = makeReview();
      mockRepo.findForEvaluation.mockResolvedValue({
        review,
        questionText: 'Q?',
        expectedAnswer: 'A',
      });
      mockEvaluator.evaluate.mockResolvedValue({
        quality: 4,
        correct: true,
        feedback: 'Nice',
      });

      const result = await service.evaluate('question-id', 'user-id', {
        userAnswer: 'my answer',
      });

      expect(mockEvaluator.evaluate).toHaveBeenCalledWith(
        { question: 'Q?', expectedAnswer: 'A', userAnswer: 'my answer' },
        'user-id',
      );
      expect(mockRepo.save).toHaveBeenCalledOnce();
      expect(result.evaluation).toEqual({
        quality: 4,
        correct: true,
        feedback: 'Nice',
      });
      expect(result.repetitions).toBe(1);
      expect(review.pullNewAttempts()[0]!.aiEvaluation).toBe('Nice');
    });

    it('throws NotFoundException when the question is not owned', async () => {
      mockRepo.findForEvaluation.mockResolvedValue(null);
      await expect(
        service.evaluate('q', 'user-id', { userAnswer: 'x' }),
      ).rejects.toThrow(NotFoundException);
      expect(mockEvaluator.evaluate).not.toHaveBeenCalled();
    });
  });
});
