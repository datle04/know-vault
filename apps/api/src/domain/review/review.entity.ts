import { calculateSM2 } from './sm2.service.js';

export interface ReconstituteReviewProps {
  id: string;
  questionId: string;
  easinessFactor: number;
  interval: number;
  repetitions: number;
  nextReviewAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecordAttemptInput {
  userId: string;
  quality: number;
  userAnswer?: string | null;
  aiEvaluation?: string | null;
}

// A new attempt produced by recordAttempt(), awaiting persistence
export interface NewReviewAttempt {
  userId: string;
  quality: number;
  userAnswer: string | null;
  aiEvaluation: string | null;
  attemptedAt: Date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export class Review {
  private _newAttempts: NewReviewAttempt[] = [];

  readonly id: string;
  readonly questionId: string;

  private _easinessFactor: number;
  private _interval: number;
  private _repetitions: number;
  private _nextReviewAt: Date;

  private constructor(props: ReconstituteReviewProps) {
    this.id = props.id;
    this.questionId = props.questionId;
    this._easinessFactor = props.easinessFactor;
    this._interval = props.interval;
    this._repetitions = props.repetitions;
    this._nextReviewAt = props.nextReviewAt;
  }

  // Rebuild from persisted state (no attempts loaded - not needed for the flow).
  static reconstitute(props: ReconstituteReviewProps): Review {
    return new Review(props);
  }

  /**
   * Grade a recall: run SM-2, advance the schedule, and queue the attempt.
   * calculateSM2 validates quality and throws before any state is mutated.
   */
  recordAttempt(input: RecordAttemptInput): void {
    const result = calculateSM2({
      quality: input.quality,
      easinessFactor: this._easinessFactor,
      interval: this._interval,
      repetitions: this._repetitions,
    });

    this._easinessFactor = result.easinessFactor;
    this._interval = result.interval;
    this._repetitions = result.repetitions;

    const now = new Date();
    this._nextReviewAt = new Date(now.getTime() + result.interval * MS_PER_DAY);

    this._newAttempts.push({
      userId: input.userId,
      quality: input.quality,
      userAnswer: input.userAnswer ?? null,
      aiEvaluation: input.aiEvaluation ?? null,
      attemptedAt: now,
    });
  }

  // Drains queued attempts for the repository to persist.
  pullNewAttempts(): NewReviewAttempt[] {
    const attempts = this._newAttempts;
    this._newAttempts = [];
    return attempts;
  }

  get easinessFactor(): number {
    return this._easinessFactor;
  }
  get interval(): number {
    return this._interval;
  }
  get repetitions(): number {
    return this._repetitions;
  }
  get nextReviewAt(): Date {
    return this._nextReviewAt;
  }
}
