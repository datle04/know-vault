import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../../common/decorators/current-user.decorator.js';
import { ReviewsService } from './reviews.service.js';
import { AttemptReviewDto } from './dto/attempt-review.dto.js';
import { ReviewQueueQueryDto } from './dto/review-queue-query.dto.js';
import { EvaluateReviewDto } from './dto/evaluate-review.dto.js';
import { Throttle } from '@nestjs/throttler';
import { RATE_LIMITS } from '../../common/rate-limits.js';

@UseGuards(JwtAuthGuard)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  @Get('queue')
  async queue(
    @Query() query: ReviewQueueQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reviewsService.getQueue(user.id, query.limit);
  }

  @Post(':questionId/attempt')
  async attempt(
    @Param('questionId') questionId: string,
    @Body() dto: AttemptReviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reviewsService.attempt(questionId, user.id, dto);
  }

  @Throttle({ default: RATE_LIMITS.aiEvaluate })
  @Post(':questionId/evaluate')
  async evaluate(
    @Param('questionId') questionId: string,
    @Body() dto: EvaluateReviewDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.reviewsService.evaluate(questionId, user.id, dto);
  }
}
