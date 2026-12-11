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

/** Signed, two decimals; anything under half a point reads as a flat zero. */
function formatDelta(delta: number): string {
  if (Math.abs(delta) < 0.005) return '0.00';
  return delta > 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2);
}

export function ReviewCard({ review, onGraded }: ReviewCardProps) {
  const t = useTranslations('reviews');
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [aiResult, setAiResult] = useState<EvaluationResult['evaluation'] | null>(null);

  const selfGrade = useSelfGradeReview();
  const aiGrade = useAiGradeReview();
  const busy = selfGrade.isPending || aiGrade.isPending;

  // Both paths end the same way: the user commits. The Oracle only advises,
  // so its verdict arrives as a highlighted button, not as a grade (ADR-0014 D4).
  const grading = revealed || aiResult !== null;

  const handleGrade = (quality: number) => {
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
        disabled={grading || busy}
        className="mt-4 w-full rounded-lg border border-gray-300 bg-white p-3 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      />

      {aiGrade.isPending && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t('aiGrading')}</p>
      )}

      {aiResult && (
        <div className="mt-4 rounded-lg bg-gray-50 p-4 dark:bg-gray-900/50">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('aiFeedbackLabel')}
          </p>
          <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{aiResult.feedback}</p>
        </div>
      )}

      {revealed && !aiResult && (
        <div className="mt-4 rounded-lg bg-gray-50 p-4 dark:bg-gray-900/50">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t('expectedAnswerLabel')}
          </p>
          <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{review.expectedAnswer}</p>
        </div>
      )}

      {grading && (
        <div className="mt-4">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {aiResult
              ? t('gradePromptAi', { grade: t(`grades.${aiResult.quality}`) })
              : t('gradePrompt')}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {review.preview.map((option) => {
              const suggested = aiResult?.quality === option.quality;
              return (
                <button
                  key={option.quality}
                  onClick={() => handleGrade(option.quality)}
                  disabled={busy}
                  className={`rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors disabled:opacity-50 ${
                    option.quality >= 3
                      ? 'bg-green-100 text-green-800 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-300'
                      : 'bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-300'
                  } ${suggested ? 'ring-2 ring-blue-500 dark:ring-blue-400' : ''}`}
                >
                  <span className="block">
                    {option.quality} · {t(`grades.${option.quality}`)}
                    {suggested && (
                      <span className="ml-1 text-xs font-normal">({t('suggestedBadge')})</span>
                    )}
                  </span>
                  {/* On a card's first two reviews every passing grade shares an
                      interval, so the ease delta is the only thing that differs. */}
                  <span className="mt-0.5 block text-xs font-normal opacity-75">
                    {t('preview.interval', { days: option.interval })} ·{' '}
                    {t('preview.ease', { delta: formatDelta(option.easinessDelta) })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!grading && (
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
