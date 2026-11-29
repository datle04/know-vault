'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useCreateNote } from '@/hooks/useNotes';

export function NoteComposer() {
  const t = useTranslations('notes.composer');
  const createNote = useCreateNote();
  const [content, setContent] = useState('');
  const [failed, setFailed] = useState(false);

  const trimmed = content.trim();

  const onSave = () => {
    setFailed(false);
    createNote.mutate(
      { content: trimmed },
      {
        onSuccess: () => setContent(''),
        onError: () => setFailed(true),
      },
    );
  };

  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <label
        htmlFor="note-composer"
        className="text-xs font-medium text-gray-500 dark:text-gray-400"
      >
        {t('label')}
      </label>

      <textarea
        id="note-composer"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={t('placeholder')}
        rows={3}
        className="mt-1.5 w-full resize-y rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm
                   text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none
                   focus:ring-1 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-900
                   dark:text-gray-100 dark:placeholder-gray-500"
      />

      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={trimmed.length === 0 || createNote.isPending}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white
                     hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
        >
          {createNote.isPending ? t('saving') : t('save')}
        </button>

        {failed && (
          <p role="status" className="text-xs text-red-600 dark:text-red-400">
            {t('error')}
          </p>
        )}
      </div>
    </div>
  );
}
