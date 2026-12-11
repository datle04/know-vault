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
    const due = {
      reviewId: 'r1',
      questionId: 'q1',
      questionText: 'Q?',
      expectedAnswer: 'A',
      difficulty: 'MEDIUM',
      nextReviewAt: new Date('2026-01-01'),
      easinessFactor: 2.5,
      interval: 6,
      repetitions: 2,
    };

    it('returns due reviews with a count', async () => {
      mockRepo.findDueByUser.mockResolvedValue([due]);

      const result = await service.getQueue('user-id', 20);

      expect(result.count).toBe(1);
      expect(result.reviews[0]).toMatchObject({
        reviewId: 'r1',
        questionId: 'q1',
      });
      expect(mockRepo.findDueByUser).toHaveBeenCalledWith(
        'user-id',
        expect.any(Date),
        20,
      );
    });

    it('previews all six grades for each card', async () => {
      mockRepo.findDueByUser.mockResolvedValue([due]);

      const [card] = (await service.getQueue('user-id', 20)).reviews;

      expect(card!.preview.map((p) => p.quality)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(card!.preview[5]!.interval).toBe(15);
      expect(card!.preview[0]!.interval).toBe(1);
    });

    it('does not expose raw SM-2 state, which the preview supersedes', async () => {
      mockRepo.findDueByUser.mockResolvedValue([due]);

      const [card] = (await service.getQueue('user-id', 20)).reviews;

      expect(card).not.toHaveProperty('easinessFactor');
      expect(card).not.toHaveProperty('repetitions');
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
    it('returns the AI evaluation without committing anything', async () => {
      const review = makeReview();
      mockRepo.findForEvaluation.mockResolvedValue({
        review,
        questionText: 'Q?',
        expectedAnswer: 'A',
      });
      mockEvaluator.evaluate.mockResolvedValue({
        quality: 4,
        correct: true,
        feedback: 'Close',
      });

      const result = await service.evaluate('question-id', 'user-id', {
        userAnswer: 'a closure remembers its scope',
      });

      expect(result).toEqual({
        evaluation: { quality: 4, correct: true, feedback: 'Close' },
      });
      // ADR-0014 D4: the Oracle advises, it does not grade.
      expect(mockRepo.save).not.toHaveBeenCalled();
      expect(review.pullNewAttempts()).toEqual([]);
      expect(review.repetitions).toBe(0);
    });

    it('grades the recall once when evaluate is followed by attempt', async () => {
      // The bug this fixes: both endpoints used to call recordAttempt, so the
      // same recall produced two ReviewAttempt rows and two EF updates.
      const review = makeReview();
      mockRepo.findForEvaluation.mockResolvedValue({
        review,
        questionText: 'Q?',
        expectedAnswer: 'A',
      });
      mockRepo.findByQuestionIdForUser.mockResolvedValue(review);
      mockEvaluator.evaluate.mockResolvedValue({
        quality: 4,
        correct: true,
        feedback: 'Close',
      });

      await service.evaluate('question-id', 'user-id', { userAnswer: 'x' });
      await service.attempt('question-id', 'user-id', {
        quality: 4,
        userAnswer: 'x',
      });

      expect(mockRepo.save).toHaveBeenCalledTimes(1);
      expect(review.repetitions).toBe(1);
      expect(review.pullNewAttempts()).toHaveLength(1);
    });

    it('throws NotFoundException when the question is not owned', async () => {
      mockRepo.findForEvaluation.mockResolvedValue(null);

      await expect(
        service.evaluate('question-id', 'user-id', { userAnswer: 'x' }),
      ).rejects.toThrow(NotFoundException);
      expect(mockEvaluator.evaluate).not.toHaveBeenCalled();
    });
  });
});
