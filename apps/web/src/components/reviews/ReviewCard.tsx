'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  DueReview,
  EvaluationResult,
  useSelfGradeReview,
  useAiGradeReview,
} from '@/hooks/useReviews';

interface ReviewCardProps {
  review: DueReview;
  onGraded: () => void;
}

const DIFFICULTY_STYLES: Record<DueReview['difficulty'], string> = {
  EASY: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
  MEDIUM: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
  HARD: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400',
};

const GRADES = [0, 1, 2, 3, 4, 5] as const;

export function ReviewCard({ review, onGraded }: ReviewCardProps) {
  const t = useTranslations('reviews');
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [aiResult, setAiResult] = useState<EvaluationResult['evaluation'] | null>(null);

  const selfGrade = useSelfGradeReview();
  const aiGrade = useAiGradeReview();
  const busy = selfGrade.isPending || aiGrade.isPending;

  const handleSelfGrade = (quality: number) => {
    selfGrade.mutate(
      {
        questionId: review.questionId,
        quality,
        userAnswer: answer.trim() || undefined,
      },
      { onSuccess: onGraded },
    );
  };

  const handleAiCheck = () => {
    aiGrade.mutate(
      { questionId: review.questionId, userAnswer: answer },
      { onSuccess: (data) => setAiResult(data.evaluation) },
    );
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <span
        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${DIFFICULTY_STYLES[review.difficulty]}`}
      >
        {t(`difficulty.${review.difficulty}`)}
      </span>

      <p className="mt-4 text-lg font-medium text-gray-900 dark:text-gray-100">
        {review.questionText}
      </p>

      <textarea
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        placeholder={t('answerPlaceholder')}
        rows={4}
        disabled={revealed || aiResult !== null || busy}
        className="mt-4 w-full rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      />

      {aiGrade.isPending && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t('aiGrading')}</p>
      )}

      {/* AI path result */}
      {aiResult && (
        <div className="mt-4 rounded-lg bg-gray-50 p-4 dark:bg-gray-900/50">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('aiFeedbackLabel')}
          </p>
          <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{aiResult.feedback}</p>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
            {t(`grades.${aiResult.quality}`)} ({aiResult.quality}/5)
          </p>
          <button
            onClick={onGraded}
            className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            {t('nextButton')}
          </button>
        </div>
      )}

      {/* Self-grade path: expected answer + 0-5 buttons */}
      {revealed && !aiResult && (
        <div className="mt-4">
          <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-900/50">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              {t('expectedAnswerLabel')}
            </p>
            <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{review.expectedAnswer}</p>
          </div>
          <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">{t('gradePrompt')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {GRADES.map((q) => (
              <button
                key={q}
                onClick={() => handleSelfGrade(q)}
                disabled={busy}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${
                  q >= 3
                    ? 'bg-green-100 text-green-800 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-300'
                    : 'bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-300'
                }`}
              >
                {q} · {t(`grades.${q}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Initial actions */}
      {!revealed && !aiResult && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            onClick={() => setRevealed(true)}
            disabled={busy}
            className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-gray-200"
          >
            {t('revealButton')}
          </button>
          <button
            onClick={handleAiCheck}
            disabled={busy || answer.trim().length === 0}
            className="rounded-lg border border-blue-600 px-4 py-2 text-sm font-medium text-blue-600 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-400 dark:text-blue-400 dark:hover:bg-blue-950/30"
          >
            {t('aiCheckButton')}
          </button>
        </div>
      )}

      {(selfGrade.isError || aiGrade.isError) && (
        <p className="mt-3 text-sm text-red-600 dark:text-red-400">{t('errors.generic')}</p>
      )}
    </div>
  );
}
