'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useNotes } from '@/hooks/useNotes';
import { ArticleContent } from '@/components/articles/ArticleContent';
import { NoteConceptTags } from '@/components/notes/NoteConceptTags';

function NotesList() {
  const t = useTranslations('notes');
  const params = useSearchParams();
  const articleId = params.get('articleId') ?? undefined;
  const conceptId = params.get('conceptId') ?? undefined;
  const filtered = Boolean(articleId || conceptId);

  const { data, isLoading, isError } = useNotes({ articleId, conceptId });
  const notes = data?.notes ?? [];

  return (
    <div className="mx-auto max-w-3xl p-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">{t('title')}</h1>
        {filtered && (
          <Link
            href="/dashboard/notes"
            className="shrink-0 text-sm text-blue-600 hover:underline dark:text-blue-400"
          >
            {t('clearFilter')}
          </Link>
        )}
      </div>

      {filtered && (
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          {articleId ? t('filteredByArticle') : t('filteredByConcept')}
        </p>
      )}

      {isLoading && <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">{t('loading')}</p>}
      {isError && <p className="mt-6 text-sm text-red-600 dark:text-red-400">{t('error')}</p>}
      {!isLoading && !isError && notes.length === 0 && (
        <p className="mt-6 text-sm text-gray-600 dark:text-gray-300">
          {filtered ? t('emptyFiltered') : t('empty')}
        </p>
      )}

      <div className="mt-6 space-y-4">
        {notes.map((note) => (
          <article
            key={note.id}
            className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800"
          >
            <div className="flex items-baseline justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
              {note.articleId ? (
                <Link
                  href={`/dashboard/articles/${note.articleId}`}
                  className="truncate text-blue-600 hover:underline dark:text-blue-400"
                >
                  {note.articleTitle}
                </Link>
              ) : (
                <span>{t('noArticle')}</span>
              )}
              <span className="shrink-0">{new Date(note.createdAt).toLocaleDateString()}</span>
            </div>

            <div className="mt-2">
              <ArticleContent content={note.content} />
            </div>

            {/* State starts from the tags, so a saved change must remount it. */}
            <NoteConceptTags
              key={note.concepts.map((c) => `${c.id}:${c.source}`).join(',')}
              noteId={note.id}
              concepts={note.concepts}
            />
          </article>
        ))}
      </div>
    </div>
  );
}

export default function NotesPage() {
  return (
    <Suspense>
      <NotesList />
    </Suspense>
  );
}
