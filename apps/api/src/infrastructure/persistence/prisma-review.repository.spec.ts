import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PrismaReviewRepository } from './prisma-review.repository.js';
import { PrismaService } from './prisma.service.js';
import { Review } from '../../domain/review/review.entity.js';

const reviewRecord = {
  id: 'review-id',
  questionId: 'question-id',
  easinessFactor: 2.5,
  interval: 1,
  repetitions: 0,
  nextReviewAt: new Date('2026-01-01'),
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
};

const mockPrisma = {
  review: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  reviewAttempt: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
};

describe('PrismaReviewRepository', () => {
  let repo: PrismaReviewRepository;
  beforeEach(() => {
    vi.resetAllMocks();
    repo = new PrismaReviewRepository(mockPrisma as unknown as PrismaService);
  });

  describe('findDueByUser()', () => {
    it('scopes by user and maps to a DueReview projection', async () => {
      mockPrisma.review.findMany.mockResolvedValue([
        {
          id: 'review-id',
          questionId: 'question-id',
          nextReviewAt: new Date('2026-01-01'),
          question: { text: 'Q?', expectedAnswer: 'A', difficulty: 'MEDIUM' },
        },
      ]);

      const due = await repo.findDueByUser(
        'user-id',
        new Date('2026-01-01'),
        20,
      );

      expect(mockPrisma.review.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            nextReviewAt: { lte: new Date('2026-01-01') },
            question: { article: { userId: 'user-id' } },
          }),
          take: 20,
        }),
      );
      expect(due).toEqual([
        {
          reviewId: 'review-id',
          questionId: 'question-id',
          questionText: 'Q?',
          expectedAnswer: 'A',
          difficulty: 'MEDIUM',
          nextReviewAt: new Date('2026-01-01'),
        },
      ]);
    });
  });

  describe('findByQuestionIdForUser', () => {
    it('returns a Review when owned by the user', async () => {
      mockPrisma.review.findFirst.mockResolvedValue(reviewRecord);

      const review = await repo.findByQuestionIdForUser(
        'question-id',
        'user-id',
      );

      expect(review).toBeInstanceOf(Review);
      expect(review?.id).toBe('review-id');
      expect(mockPrisma.review.findFirst).toHaveBeenCalledWith({
        where: {
          questionId: 'question-id',
          question: { article: { userId: 'user-id' } },
        },
      });
    });

    it('returns null when not owned by the user', async () => {
      mockPrisma.review.findFirst.mockResolvedValue(null);
      expect(
        await repo.findByQuestionIdForUser('question-id', 'other-user'),
      ).toBeNull();
    });
  });

  describe('findForEvaluation()', () => {
    it('returns the review plus question content when owned', async () => {
      mockPrisma.review.findFirst.mockResolvedValue({
        ...reviewRecord,
        question: { text: 'Q?', expectedAnswer: 'A' },
      });

      const found = await repo.findForEvaluation('question-id', 'user-id');

      expect(found?.review).toBeInstanceOf(Review);
      expect(found?.questionText).toBe('Q?');
      expect(found?.expectedAnswer).toBe('A');
    });

    it('returns null when not owned', async () => {
      mockPrisma.review.findFirst.mockResolvedValue(null);
      expect(await repo.findForEvaluation('question-id', 'other')).toBeNull();
    });
  });

  describe('save()', () => {
    it('updates SM-2 state and inserts attempts in one transaction', async () => {
      mockPrisma.review.update.mockReturnValue('update-op');
      mockPrisma.reviewAttempt.create.mockReturnValue('create-op');
      mockPrisma.$transaction.mockResolvedValue([]);

      const review = Review.reconstitute(reviewRecord);
      review.recordAttempt({
        userId: 'user-id',
        quality: 5,
        userAnswer: 'ans',
      });

      await repo.save(review);

      expect(mockPrisma.review.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'review-id' },
          data: expect.objectContaining({ repetitions: 1 }),
        }),
      );
      expect(mockPrisma.reviewAttempt.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            reviewId: 'review-id',
            userId: 'user-id',
            quality: 5,
            userAnswer: 'ans',
          }),
        }),
      );
      expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
    });
  });
});
