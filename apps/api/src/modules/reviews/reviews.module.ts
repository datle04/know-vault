import { Module } from '@nestjs/common';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';
import { REVIEW_REPOSITORY } from '../../domain/review/review.repository.js';
import { PrismaReviewRepository } from '../../infrastructure/persistence/prisma-review.repository.js';

@Module({
  controllers: [ReviewsController],
  providers: [
    ReviewsService,
    { provide: REVIEW_REPOSITORY, useClass: PrismaReviewRepository },
  ],
})
export class ReviewsModule {}
