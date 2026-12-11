import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface DueReview {
  reviewId: string;
  questionId: string;
  questionText: string;
  expectedAnswer: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  nextReviewAt: string;
}

interface ReviewQueueResponse {
  reviews: DueReview[];
  count: number;
}

interface AttemptResult {
  nextReviewAt: string;
  interval: number;
  repetitions: number;
  easinessFactor: number;
}

export interface SM2Preview {
  quality: number;
  interval: number;
  repetitions: number;
  easinessFactor: number;
  easinessDelta: number;
}

export interface DueReview {
  reviewId: string;
  questionId: string;
  questionText: string;
  expectedAnswer: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  nextReviewAt: string;
  /** What each grade would do. Nothing is committed until attempt (ADR-0014). */
  preview: SM2Preview[];
}

export interface EvaluationResult {
  evaluation: { quality: number; correct: boolean; feedback: string };
}

export function useReviewQueue() {
  return useQuery<ReviewQueueResponse>({
    queryKey: ['reviews', 'queue'],
    queryFn: () => api.get<ReviewQueueResponse>('/reviews/queue').then((r) => r.data),
    staleTime: 0, // fetch a fresh queue each time the page mounts
    refetchOnWindowFocus: false, // keep the session snapshot stable mid-review
  });
}

export function useSelfGradeReview() {
  return useMutation({
    mutationFn: (vars: { questionId: string; quality: number; userAnswer?: string }) =>
      api
        .post<AttemptResult>(`/reviews/${vars.questionId}/attempt`, {
          quality: vars.quality,
          userAnswer: vars.userAnswer,
        })
        .then((r) => r.data),
  });
}

export function useAiGradeReview() {
  return useMutation({
    mutationFn: (vars: { questionId: string; userAnswer: string }) =>
      api
        .post<EvaluationResult>(`/reviews/${vars.questionId}/evaluate`, {
          userAnswer: vars.userAnswer,
        })
        .then((r) => r.data),
  });
}
