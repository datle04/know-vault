'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useReviewQueue } from '@/hooks/useReviews';
import { ReviewCard } from '@/components/reviews/ReviewCard';

export default function ReviewPage() {
  const t = useTranslations('reviews');
  const { data, isLoading, isError } = useReviewQueue();
  const [currentIndex, setCurrentIndex] = useState(0);

  if (isLoading) {
    return <Centered>{t('loading')}</Centered>;
  }

  if (isError) {
    return <Centered className="text-red-600 dark:text-red-400">{t('errors.generic')}</Centered>;
  }

  const reviews = data?.reviews ?? [];

  // Empty queue — nothing due
  if (reviews.length === 0) {
    return (
      <Centered>
        <p className="text-gray-600 dark:text-gray-300">{t('empty')}</p>
        <BackLink label={t('backToLibrary')} />
      </Centered>
    );
  }

  // Finished the snapshot
  if (currentIndex >= reviews.length) {
    return (
      <Centered>
        <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">{t('doneTitle')}</h2>
        <p className="mt-1 text-gray-600 dark:text-gray-300">{t('doneSubtitle')}</p>
        <BackLink label={t('backToLibrary')} />
      </Centered>
    );
  }

  const current = reviews[currentIndex];

  return (
    <div className="mx-auto max-w-2xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">{t('title')}</h1>
        <span className="text-sm text-gray-500 dark:text-gray-400">
          {t('progress', {
            current: currentIndex + 1,
            total: reviews.length,
          })}
        </span>
      </div>

      <div className="mb-6 h-1.5 w-full rounded-full bg-gray-200 dark:bg-gray-700">
        <div
          className="h-1.5 rounded-full bg-blue-600 transition-all"
          style={{ width: `${(currentIndex / reviews.length) * 100}%` }}
        />
      </div>

      <ReviewCard
        key={current!.reviewId}
        review={current!}
        onGraded={() => setCurrentIndex((i) => i + 1)}
      />
    </div>
  );
}

function Centered({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
      <div className={className}>{children}</div>
    </div>
  );
}

function BackLink({ label }: { label: string }) {
  return (
    <Link
      href="/dashboard"
      className="mt-4 inline-block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
    >
      {label}
    </Link>
  );
}
