'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useArticle } from '@/hooks/useArticles';
import { ArticleStatusBadge } from '@/components/articles/ArticleStatusBadge';
import { HighlightableArticle } from '@/components/articles/HighlightableArticle';

export default function ArticleReaderPage() {
  const t = useTranslations('articles.reader');
  const tList = useTranslations('articles.list');
  const { id } = useParams<{ id: string }>();

  const article = useArticle(id);

  if (article.isLoading) {
    return (
      <p className="mx-auto max-w-3xl p-6 text-sm text-gray-500 dark:text-gray-400">
        {t('loading')}
      </p>
    );
  }
  if (article.isError || !article.data) {
    return (
      <p className="mx-auto max-w-3xl p-6 text-sm text-red-600 dark:text-red-400">
        {t('notFound')}
      </p>
    );
  }

  const a = article.data;

  return (
    <article className="mx-auto max-w-3xl p-6">
      <Link href="/dashboard" className="text-sm text-blue-600 hover:underline dark:text-blue-400">
        ← {t('backToLibrary')}
      </Link>

      <h1 className="mt-3 text-2xl font-bold text-gray-900 dark:text-gray-100">{a.title}</h1>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
        {a.author && <span>{a.author}</span>}
        {a.siteName && <span>{a.siteName}</span>}
        <span>{tList('readingTime', { min: a.readingTimeMin })}</span>
        <span>{tList('wordCount', { count: a.wordCount })}</span>
        <ArticleStatusBadge status={a.status} />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <a
          href={a.url}
          target="_blank"
          rel="noreferrer noopener"
          className="text-gray-400 hover:underline dark:text-gray-500"
        >
          {t('openOriginal')}
        </a>
        <Link
          href={`/dashboard/notes?articleId=${a.id}`}
          className="text-blue-600 hover:underline dark:text-blue-400"
        >
          {t('notesLink')}
        </Link>
      </div>

      <hr className="my-6 border-gray-200 dark:border-gray-700" />

      <HighlightableArticle articleId={a.id} content={a.content} highlights={a.highlights} />
    </article>
  );
}
