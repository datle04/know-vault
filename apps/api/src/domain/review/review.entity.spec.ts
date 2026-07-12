import { describe, it, expect } from 'vitest';
import { Review } from './review.entity.js';

const makeReview = (
  overrides: Partial<{
    easinessFactor: number;
    interval: number;
    repetitions: number;
  }> = {},
) =>
  Review.reconstitute({
    id: 'review-id',
    questionId: 'question-id',
    easinessFactor: overrides.easinessFactor ?? 2.5,
    interval: overrides.interval ?? 1,
    repetitions: overrides.repetitions ?? 0,
    nextReviewAt: new Date('2026-01-01'),
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  });

describe('Review', () => {
  describe('recordAttempt()', () => {
    it('runs SM-2 and updates the schedule on a good recall', () => {
      const review = makeReview();
      review.recordAttempt({ userId: 'user-id', quality: 5 });
      expect(review.repetitions).toBe(1);
      expect(review.interval).toBe(1);
      expect(review.easinessFactor).toBeCloseTo(2.6);
    });

    it('moves nextReviewAt forward by the new interval', () => {
      const review = makeReview({
        interval: 6,
        repetitions: 2,
        easinessFactor: 2.5,
      });
      const before = Date.now();
      review.recordAttempt({ userId: 'user-id', quality: 5 }); // interval → round(6*2.5)=15
      const expectedMin = before + 15 * 24 * 60 * 60 * 1000 - 1000;
      expect(review.nextReviewAt.getTime()).toBeGreaterThanOrEqual(expectedMin);
    });

    it('resets on a failed recall (quality < 3)', () => {
      const review = makeReview({ interval: 20, repetitions: 5 });
      review.recordAttempt({ userId: 'user-id', quality: 1 });
      expect(review.repetitions).toBe(0);
      expect(review.interval).toBe(1);
    });

    it('queues a new attempt with the given data', () => {
      const review = makeReview();
      review.recordAttempt({
        userId: 'user-id',
        quality: 4,
        userAnswer: 'my answer',
      });
      const attempts = review.pullNewAttempts();
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({
        userId: 'user-id',
        quality: 4,
        userAnswer: 'my answer',
        aiEvaluation: null,
      });
    });

    it('stores userAnswer as null when omitted', () => {
      const review = makeReview();
      review.recordAttempt({ userId: 'user-id', quality: 3 });
      expect(review.pullNewAttempts()[0]!.userAnswer).toBeNull();
    });

    it('throws and does not mutate state on invalid quality', () => {
      const review = makeReview();
      expect(() =>
        review.recordAttempt({ userId: 'user-id', quality: 9 }),
      ).toThrow(RangeError);
      expect(review.repetitions).toBe(0);
      expect(review.interval).toBe(1);
      expect(review.pullNewAttempts()).toHaveLength(0);
    });

    it('stores aiEvaluation when provided', () => {
      const review = makeReview();
      review.recordAttempt({
        userId: 'user-id',
        quality: 4,
        aiEvaluation: 'Good but incomplete',
      });
      expect(review.pullNewAttempts()[0]!.aiEvaluation).toBe(
        'Good but incomplete',
      );
    });
  });

  describe('pullNewAttempts()', () => {
    it('empties the queue after pulling', () => {
      const review = makeReview();
      review.recordAttempt({ userId: 'user-id', quality: 5 });
      review.pullNewAttempts();
      expect(review.pullNewAttempts()).toHaveLength(0);
    });
  });
});
