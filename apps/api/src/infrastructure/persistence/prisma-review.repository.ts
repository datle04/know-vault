import { Injectable } from '@nestjs/common';
import { Review as PrismaReview } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  DueReview,
  IReviewRepository,
  ReviewWithQuestion,
} from '../../domain/review/review.repository.js';
import { Review } from '../../domain/review/review.entity.js';

@Injectable()
export class PrismaReviewRepository implements IReviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findDueByUser(
    userId: string,
    now: Date,
    limit: number,
  ): Promise<DueReview[]> {
    const rows = await this.prisma.review.findMany({
      where: {
        nextReviewAt: { lte: now },
        question: { article: { userId } }, // ownership via relation filter
      },
      orderBy: { nextReviewAt: 'asc' },
      take: limit,
      select: {
        id: true,
        questionId: true,
        nextReviewAt: true,
        easinessFactor: true,
        interval: true,
        repetitions: true,
        question: {
          select: { text: true, expectedAnswer: true, difficulty: true },
        },
      },
    });

    return rows.map((r) => ({
      reviewId: r.id,
      questionId: r.questionId,
      questionText: r.question.text,
      expectedAnswer: r.question.expectedAnswer,
      difficulty: r.question.difficulty,
      nextReviewAt: r.nextReviewAt,
      easinessFactor: r.easinessFactor,
      interval: r.interval,
      repetitions: r.repetitions,
    }));
  }

  async findByQuestionIdForUser(
    questionId: string,
    userId: string,
  ): Promise<Review | null> {
    const record = await this.prisma.review.findFirst({
      where: {
        questionId,
        question: { article: { userId } }, // null if now owned by this user
      },
    });
    return record ? this.toDomain(record) : null;
  }

  async findForEvaluation(
    questionId: string,
    userId: string,
  ): Promise<ReviewWithQuestion | null> {
    const record = await this.prisma.review.findFirst({
      where: {
        questionId,
        question: { article: { userId } },
      },
      include: {
        question: { select: { text: true, expectedAnswer: true } },
      },
    });
    if (!record) return null;
    return {
      review: this.toDomain(record),
      questionText: record.question.text,
      expectedAnswer: record.question.expectedAnswer,
    };
  }

  async save(review: Review): Promise<void> {
    const attempts = review.pullNewAttempts();

    await this.prisma.$transaction([
      this.prisma.review.update({
        where: { id: review.id },
        data: {
          easinessFactor: review.easinessFactor,
          interval: review.interval,
          repetitions: review.repetitions,
          nextReviewAt: review.nextReviewAt,
        },
      }),
      ...attempts.map((a) =>
        this.prisma.reviewAttempt.create({
          data: {
            reviewId: review.id,
            userId: a.userId,
            quality: a.quality,
            userAnswer: a.userAnswer,
            aiEvaluation: a.aiEvaluation,
            attemptedAt: a.attemptedAt,
          },
        }),
      ),
    ]);
  }

  private toDomain(record: PrismaReview): Review {
    return Review.reconstitute({
      id: record.id,
      questionId: record.questionId,
      easinessFactor: record.easinessFactor,
      interval: record.interval,
      repetitions: record.repetitions,
      nextReviewAt: record.nextReviewAt,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    });
  }
}
