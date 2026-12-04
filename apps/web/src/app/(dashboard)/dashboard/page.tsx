'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useArticles } from '@/hooks/useArticles';
import { ArticleStatusBadge } from '@/components/articles/ArticleStatusBadge';

export default function DashboardPage() {
  const t = useTranslations('articles.list');

  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');

  const { data, isLoading, isError } = useArticles({
    page: 1,
    limit: 20,
    ...(search ? { search } : {}),
  });

  const articles = data?.articles ?? [];
  const total = data?.total;
  const hasMore = data?.hasMore ?? false;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(searchInput);
  };

  return (
    <div className="p-6">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{t('title')}</h1>
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            {total !== undefined
              ? t('count', { count: total })
              : t(hasMore ? 'searchCountMore' : 'searchCount', {
                  count: articles.length,
                })}
          </p>
        </div>
        <Link
          href="/dashboard/save"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
        >
          {t('saveButton')}
        </Link>
      </div>

      <form onSubmit={handleSearch} className="mb-6">
        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        />
      </form>

      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>
      ) : isError ? (
        <p className="text-sm text-red-600 dark:text-red-400">{t('error')}</p>
      ) : articles.length === 0 ? (
        <p className="text-sm text-gray-500 dark:text-gray-400">{t('empty')}</p>
      ) : (
        <div className="space-y-3">
          {articles.map((article) => (
            <Link
              key={article.id}
              href={`/dashboard/articles/${article.id}`}
              className="block rounded-lg border border-gray-200 bg-white p-4 transition-colors hover:border-gray-300 dark:border-gray-700 dark:bg-gray-800 dark:hover:border-gray-600"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">
                    {article.title}
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-gray-400 dark:text-gray-500">
                    {article.url}
                  </p>
                </div>
                <ArticleStatusBadge status={article.status} />
              </div>

              <div className="mt-2 flex items-center gap-3 text-xs text-gray-400 dark:text-gray-500">
                {article.author && <span>{article.author}</span>}
                <span>{t('readingTime', { min: article.readingTimeMin })}</span>
                <span>{t('wordCount', { count: article.wordCount })}</span>
                <span title={t('aiCostTooltip')}>${article.aiCost.toFixed(4)}</span>
                <span>{new Date(article.savedAt).toLocaleDateString()}</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
