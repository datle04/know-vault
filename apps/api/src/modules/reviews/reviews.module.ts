import { Module } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { AnswerEvaluationService } from './answer-evaluation.service.js';
import { AiModule } from '../ai/providers/ai.module.js';
import { REVIEW_REPOSITORY } from '../../domain/review/review.repository.js';
import { PrismaReviewRepository } from '../../infrastructure/persistence/prisma-review.repository.js';

@Module({
  imports: [AiModule],
  controllers: [ReviewsController],
  providers: [
    ReviewsService,
    AnswerEvaluationService,
    { provide: REVIEW_REPOSITORY, useClass: PrismaReviewRepository },
  ],
})
export class ReviewsModule {}
