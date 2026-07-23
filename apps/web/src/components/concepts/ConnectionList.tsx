'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { RelatedConcept } from '@/hooks/useConcepts';

interface ConnectionListProps {
  title: string;
  hint: string;
  items: RelatedConcept[];
  isLoading: boolean;
  isError: boolean;
}

export function ConnectionList({ title, hint, items, isLoading, isError }: ConnectionListProps) {
  const t = useTranslations('concepts');

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
      <h3 className="font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
      <p className="mt-0.5 text-xs text-gray-400 dark:text-gray-500">{hint}</p>

      {isLoading && <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>}
      {isError && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{t('error')}</p>}
      {!isLoading && !isError && items.length === 0 && (
        <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">{t('emptyConnections')}</p>
      )}

      <ul className="mt-3 space-y-2">
        {items.map((c) => (
          <li key={`${c.id}-${c.source}`}>
            <Link
              href={`/dashboard/concepts/${c.id}`}
              className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-700/50"
            >
              <span className="text-sm text-gray-800 dark:text-gray-200">{c.name}</span>
              <span className="flex items-center gap-2">
                <span className="text-xs text-gray-400 dark:text-gray-500">
                  {Math.round(c.strength * 100)}%
                </span>
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500 dark:bg-gray-700 dark:text-gray-400">
                  {t(`sourceLabels.${c.source}`)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
