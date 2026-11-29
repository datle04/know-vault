'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useNotes } from '@/hooks/useNotes';
import { NoteCard } from '@/components/notes/NoteCard';
import { NoteComposer } from '@/components/notes/NoteComposer';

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

      {/* A standalone note would not match an active filter, so it would
          vanish the moment it was created. */}
      {!filtered && (
        <div className="mt-6">
          <NoteComposer />
        </div>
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
          <NoteCard key={note.id} note={note} />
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
