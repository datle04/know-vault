'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useReprocessArticle } from '@/hooks/useArticles';
import { errorCodeOf } from '@/lib/error-code';

const ERROR_KEYS: Record<string, string> = {
  ARTICLE_ALREADY_PROCESSED: 'alreadyProcessed',
  ARTICLE_PROCESSING_IN_FLIGHT: 'processingInFlight',
  ARTICLE_NOT_FOUND: 'notFound',
};

export function RetryArticleButton({ articleId }: { articleId: string }) {
  const t = useTranslations('articles');
  const [error, setError] = useState<string | null>(null);
  const { mutate, isPending } = useReprocessArticle();

  const handleClick = () => {
    setError(null);
    mutate(articleId, {
      onError: (err) => {
        const key = ERROR_KEYS[errorCodeOf(err) ?? ''] ?? 'retryGeneric';
        setError(t(`errors.${key}`));
      },
    });
  };

  return (
    <div className="text-right">
      <button
        type="button"
        onClick={handleClick}
        disabled={isPending}
        className="rounded-md border border-gray-300 px-2 py-1 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
      >
        {isPending ? t('list.retrying') : t('list.retry')}
      </button>
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
