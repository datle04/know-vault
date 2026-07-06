import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  IReviewRepository,
  REVIEW_REPOSITORY,
} from '../../domain/review/review.repository.js';
import { AttemptReviewDto } from './dto/attempt-review.dto.js';

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(REVIEW_REPOSITORY)
    private readonly reviews: IReviewRepository,
  ) {}

  async getQueue(userId: string, limit = 20) {
    const due = await this.reviews.findDueByUser(userId, new Date(), limit);
    return { reviews: due, count: due.length };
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
}
