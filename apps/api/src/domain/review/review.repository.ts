import { Review } from './review.entity.js';

export const REVIEW_REPOSITORY = 'REVIEW_REPOSITORY';

/** Read-model projection for the review queue (CQRS-lite — not a full entity). */
export interface DueReview {
  reviewId: string;
  questionId: string;
  questionText: string;
  expectedAnswer: string;
  difficulty: string;
  nextReviewAt: Date;
  /** SM-2 state, so the queue can preview each grade without committing one. */
  easinessFactor: number;
  interval: number;
  repetitions: number;
}
/** A review plus the question content needed to grade an answer. */
export interface ReviewWithQuestion {
  review: Review;
  questionText: string;
  expectedAnswer: string;
}

export interface IReviewRepository {
  /** Reviews due for the user (nextReviewAt <= now), scoped via question→article→userId. */
  findDueByUser(userId: string, now: Date, limit: number): Promise<DueReview[]>;

  /** The review for a question, only if it belongs to the user; null otherwise. */
  findByQuestionIdForUser(
    questionId: string,
    userId: string,
  ): Promise<Review | null>;

  /** Persists SM-2 state changes and inserts any queued attempts. */
  save(review: Review): Promise<void>;

  /** Review + question content for AI grading, only if owned by the user. */
  findForEvaluation(
    questionId: string,
    userId: string,
  ): Promise<ReviewWithQuestion | null>;
}
