'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useUpdateNote, type Note } from '@/hooks/useNotes';

interface NoteConceptTagsProps {
  noteId: string;
  concepts: Note['concepts'];
}

export function NoteConceptTags({ noteId, concepts }: NoteConceptTagsProps) {
  const t = useTranslations('notes.tags');
  const updateNote = useUpdateNote();
  const [failed, setFailed] = useState(false);

  const suggested = concepts.filter((c) => c.source === 'AI_SUGGESTED');
  const owned = concepts.filter((c) => c.source !== 'AI_SUGGESTED');

  // Suggestions start unticked: keeping one has to be a decision, not a default.
  const [selected, setSelected] = useState<string[]>(() => owned.map((c) => c.id));

  const toggle = (id: string) =>
    setSelected((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));

  const unchanged = selected.length === owned.length && owned.every((c) => selected.includes(c.id));

  // Even ticking nothing is an answer: it rejects every pending suggestion.
  const canSave = suggested.length > 0 || !unchanged;

  const onSave = () => {
    setFailed(false);
    updateNote.mutate({ id: noteId, conceptIds: selected }, { onError: () => setFailed(true) });
  };

  const chip = (id: string, name: string, isSuggestion: boolean) => {
    const on = selected.includes(id);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={on}
        onClick={() => toggle(id)}
        className={`rounded-full px-2.5 py-1 text-xs transition-colors ${
          isSuggestion ? 'border border-dashed' : 'border'
        } ${
          on
            ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-500/15 dark:text-blue-300'
            : 'border-gray-300 text-gray-500 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-800'
        }`}
      >
        {name}
      </button>
    );
  };

  return (
    <div className="mt-3">
      <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400">{t('heading')}</h3>

      {concepts.length === 0 && (
        <p className="mt-1.5 text-xs text-gray-400 dark:text-gray-500">{t('none')}</p>
      )}

      {owned.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {owned.map((c) => chip(c.id, c.name, false))}
        </div>
      )}

      {suggested.length > 0 && (
        <div className="mt-2.5">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('suggestedHeading')} — {t('suggestedHint')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {suggested.map((c) => chip(c.id, c.name, true))}
          </div>
        </div>
      )}

      {canSave && (
        <button
          type="button"
          onClick={onSave}
          disabled={updateNote.isPending}
          className="mt-2.5 rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
        >
          {updateNote.isPending ? t('saving') : t('save')}
        </button>
      )}

      {failed && (
        <p role="status" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
          {t('error')}
        </p>
      )}
    </div>
  );
}
