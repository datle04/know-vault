'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { Note } from '@/hooks/useNotes';

/** Margin kept between the popover and both the selection and the viewport. */
const GAP = 8;

interface HighlightPopoverProps {
  rect: DOMRect;
  note: Note | null;
  busy: boolean;
  onSaveNote: (content: string) => void;
  onRemoveNote: () => void;
  onDeleteHighlight: () => void;
  onClose: () => void;
}

export function HighlightPopover({
  rect,
  note,
  busy,
  onSaveNote,
  onRemoveNote,
  onDeleteHighlight,
  onClose,
}: HighlightPopoverProps) {
  const t = useTranslations('articles.reader.highlights');
  const [draft, setDraft] = useState(note?.content ?? '');
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: rect.left, top: rect.bottom + GAP });

  // Measured, not estimated: the height depends on the note and the confirm row.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();

    const left = Math.max(GAP, Math.min(rect.left, window.innerWidth - width - GAP));
    const below = rect.bottom + GAP;
    const top =
      below + height > window.innerHeight ? Math.max(GAP, rect.top - height - GAP) : below;

    setPos({ left, top });
  }, [rect]);

  const trimmed = draft.trim();

  return (
    <div
      role="dialog"
      ref={ref}
      aria-label={t('note.label')}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-20 w-72 rounded-lg border border-gray-200 bg-white p-3
                 shadow-lg dark:border-gray-700 dark:bg-gray-800"
      style={{ left: pos.left, top: pos.top }}
    >
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={t('note.placeholder')}
        rows={4}
        className="w-full resize-y rounded border border-gray-300 bg-white p-2 text-sm
                   text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none
                   dark:border-gray-600 dark:bg-gray-900 dark:text-gray-100"
      />

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          disabled={busy || trimmed.length === 0 || trimmed === note?.content}
          onClick={() => onSaveNote(trimmed)}
          className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white
                     hover:bg-blue-700 disabled:opacity-50"
        >
          {t('note.save')}
        </button>

        {note && (
          <button
            type="button"
            disabled={busy}
            onClick={onRemoveNote}
            className="rounded px-2 py-1 text-xs text-gray-600 hover:underline
                       disabled:opacity-50 dark:text-gray-300"
          >
            {t('note.remove')}
          </button>
        )}

        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded px-2 py-1 text-xs text-gray-500 hover:underline
                     dark:text-gray-400"
        >
          {t('close')}
        </button>
      </div>

      <hr className="my-2 border-gray-200 dark:border-gray-700" />

      {confirming ? (
        <div className="flex items-center gap-2">
          {/* Deleting the highlight never deletes the note: say so. */}
          <p className="text-xs text-gray-600 dark:text-gray-300">
            {note ? t('confirmDeleteWithNote') : t('confirmDelete')}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={onDeleteHighlight}
            className="ml-auto rounded bg-red-600 px-2 py-1 text-xs font-medium text-white
                       hover:bg-red-700 disabled:opacity-50"
          >
            {t('confirm')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="text-xs text-red-600 hover:underline dark:text-red-400"
        >
          {t('delete')}
        </button>
      )}
    </div>
  );
}
