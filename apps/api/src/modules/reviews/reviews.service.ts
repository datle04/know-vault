import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  IReviewRepository,
  REVIEW_REPOSITORY,
} from '../../domain/review/review.repository.js';
import { AttemptReviewDto } from './dto/attempt-review.dto.js';
import { EvaluateReviewDto } from './dto/evaluate-review.dto.js';
import { AnswerEvaluationService } from './answer-evaluation.service.js';
import { previewAll } from '../../domain/review/sm2.service.js';

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviews: IReviewRepository,
    private readonly evaluator: AnswerEvaluationService,
  ) {}

  async getQueue(userId: string, limit = 20) {
    const due = await this.reviews.findDueByUser(userId, new Date(), limit);

    const reviews = due.map(
      ({ easinessFactor, interval, repetitions, ...card }) => ({
        ...card,
        // Six buttons, six outcomes, none of them committed (ADR-0014 N2).
        preview: previewAll({ easinessFactor, interval, repetitions }),
      }),
    );

    return { reviews, count: reviews.length };
  }

  async attempt(questionId: string, userId: string, dto: AttemptReviewDto) {
    const review = await this.reviews.findByQuestionIdForUser(
      questionId,
      userId,
    );
    if (!review) {
      throw new NotFoundException({ errorCode: 'REVIEW_NOT_FOUND' });
    }

    review.recordAttempt({
      userId,
      quality: dto.quality,
      userAnswer: dto.userAnswer,
    });

    await this.reviews.save(review);

    return {
      nextReviewAt: review.nextReviewAt,
      interval: review.interval,
      repetitions: review.repetitions,
      easinessFactor: review.easinessFactor,
    };
  }

  /**
   * Read-only. The Oracle advises; only attempt() commits a grade, so calling
   * both no longer grades the same recall twice. ADR-0014 D4.
   */
  async evaluate(questionId: string, userId: string, dto: EvaluateReviewDto) {
    const found = await this.reviews.findForEvaluation(questionId, userId);
    if (!found) {
      throw new NotFoundException({ errorCode: 'REVIEW_NOT_FOUND' });
    }

    const evaluation = await this.evaluator.evaluate(
      {
        question: found.questionText,
        expectedAnswer: found.expectedAnswer,
        userAnswer: dto.userAnswer,
      },
      userId,
    );

    return {
      evaluation: {
        quality: evaluation.quality,
        correct: evaluation.correct,
        feedback: evaluation.feedback,
      },
    };
  }
}
