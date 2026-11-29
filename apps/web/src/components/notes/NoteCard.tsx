'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useDeleteNote, useUpdateNote, type Note } from '@/hooks/useNotes';
import { MarkdownContent } from '@/components/markdown/MarkdownContent';
import { NoteConceptTags } from './NoteConceptTags';

export function NoteCard({ note }: { note: Note }) {
  const t = useTranslations('notes');
  const updateNote = useUpdateNote();
  const deleteNote = useDeleteNote();

  const [draft, setDraft] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [failed, setFailed] = useState(false);

  const editing = draft !== null;
  const busy = updateNote.isPending || deleteNote.isPending;

  const onSave = () => {
    if (draft === null) return;
    setFailed(false);
    // conceptIds is omitted, so the tags are left exactly as they are.
    updateNote.mutate(
      { id: note.id, content: draft.trim() },
      { onSuccess: () => setDraft(null), onError: () => setFailed(true) },
    );
  };

  return (
    <article className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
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

      {editing ? (
        <textarea
          aria-label={t('card.edit')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={4}
          className="mt-2 w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm
                     text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1
                     focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
        />
      ) : (
        <div className="mt-2">
          <MarkdownContent content={note.content} />
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {editing ? (
          <>
            <button
              type="button"
              onClick={onSave}
              disabled={draft.trim().length === 0 || busy}
              className="rounded-lg bg-blue-600 px-2.5 py-1 font-medium text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
            >
              {t('card.save')}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setFailed(false);
              }}
              className="rounded-lg border border-gray-300 px-2.5 py-1 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              {t('card.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setDraft(note.content)}
            className="rounded-lg border border-gray-300 px-2.5 py-1 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
          >
            {t('card.edit')}
          </button>
        )}

        {confirming ? (
          <>
            <span className="text-gray-600 dark:text-gray-300">
              {note.highlightId ? t('card.confirmDeleteWithHighlight') : t('card.confirmDelete')}
            </span>
            <button
              type="button"
              onClick={() => deleteNote.mutate(note.id, { onError: () => setFailed(true) })}
              disabled={busy}
              className="rounded-lg bg-red-600 px-2.5 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              {t('card.confirm')}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-lg border border-gray-300 px-2.5 py-1 text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
            >
              {t('card.cancel')}
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="rounded-lg border border-gray-300 px-2.5 py-1 text-gray-600 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            {t('card.delete')}
          </button>
        )}

        {failed && (
          <p role="status" className="text-red-600 dark:text-red-400">
            {t('card.error')}
          </p>
        )}
      </div>

      {/* State starts from the tags, so a saved change must remount it. */}
      <NoteConceptTags
        key={note.concepts.map((c) => `${c.id}:${c.source}`).join(',')}
        noteId={note.id}
        concepts={note.concepts}
      />
    </article>
  );
}
