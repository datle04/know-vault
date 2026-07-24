'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useConcepts } from '@/hooks/useConcepts';

export default function ConceptsPage() {
  const t = useTranslations('concepts');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  // Debounce: fetch only after the user stops typing for 300ms.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const { data, isLoading, isError } = useConcepts(search || undefined);
  const concepts = data?.concepts ?? [];

  return (
    <div className="mx-auto max-w-5xl p-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">{t('listTitle')}</h1>
        <Link
          href="/dashboard/concepts/graph"
          className="shrink-0 rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
        >
          {t('graphLink')}
        </Link>
      </div>

      <input
        type="search"
        value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)}
        placeholder={t('searchPlaceholder')}
        className="mt-4 w-full max-w-sm rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      />

      {isLoading && <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>}
      {isError && <p className="mt-6 text-sm text-red-600 dark:text-red-400">{t('error')}</p>}
      {!isLoading && !isError && concepts.length === 0 && (
        <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">{t('empty')}</p>
      )}

      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {concepts.map((c) => (
          <Link
            key={c.id}
            href={`/dashboard/concepts/${c.id}`}
            className="group rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-shadow hover:shadow-md dark:border-gray-700 dark:bg-gray-800"
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: c.customColor ?? '#94a3b8' }}
              />
              <h2 className="font-medium text-gray-900 group-hover:text-blue-600 dark:text-gray-100 dark:group-hover:text-blue-400">
                {c.name}
              </h2>
            </div>
            {c.description && (
              <p className="mt-2 line-clamp-2 text-sm text-gray-500 dark:text-gray-400">
                {c.description}
              </p>
            )}
            <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">
              {t('articleCount', { count: c.articleCount })}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
