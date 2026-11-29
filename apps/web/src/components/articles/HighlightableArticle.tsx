'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { MarkdownContent } from '../markdown/MarkdownContent';
import { HighlightToolbar } from './HighlightToolbar';
import { selectionToSourceRange, type SourceRange } from '@/lib/markdown/selection-offsets';
import { errorCodeOf } from '@/lib/error-code';
import type { Highlight } from '@/hooks/useArticles';
import { HighlightPopover } from './HighlightPopover';
import { useCreateHighlight, useDeleteHighlight } from '@/hooks/useHighlights';
import { useCreateNote, useDeleteNote, useNotes, useUpdateNote } from '@/hooks/useNotes';

interface HighlightableArticleProps {
  articleId: string;
  content: string;
  highlights: Highlight[];
}

interface PendingSelection extends SourceRange {
  rect: DOMRect;
}

export function HighlightableArticle({
  articleId,
  content,
  highlights,
}: HighlightableArticleProps) {
  const t = useTranslations('articles.reader.highlights');
  const containerRef = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<PendingSelection | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const [active, setActive] = useState<{ id: string; rect: DOMRect } | null>(null);

  const createHighlight = useCreateHighlight(articleId);
  const deleteHighlight = useDeleteHighlight(articleId);
  const notes = useNotes({ articleId });
  const createNote = useCreateNote();
  const updateNote = useUpdateNote();
  const deleteNote = useDeleteNote();

  const activeNote = notes.data?.notes.find((n) => n.highlightId === active?.id) ?? null;

  const capture = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const selection = window.getSelection();
    const range = selectionToSourceRange(selection, container);
    if (!range || !selection) {
      setPending(null);
      return;
    }

    setErrorKey(null);
    setPending({ ...range, rect: selection.getRangeAt(0).getBoundingClientRect() });
  }, []);

  // A fixed toolbar would drift away from its text once the page scrolls.
  useEffect(() => {
    const clear = () => {
      setPending(null);
      setActive(null);
    };
    window.addEventListener('scroll', clear, true);
    return () => window.removeEventListener('scroll', clear, true);
  }, []);

  // The toolbar and popover sit outside the container, so "outside" means none of the three.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('[role="dialog"],[role="toolbar"]')) return;
      if (containerRef.current?.contains(target)) return;
      setActive(null);
      setPending(null);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const onContentClick = (e: React.MouseEvent) => {
    // mouseup fires first: a click that ends a selection must not close the toolbar.
    if (!window.getSelection()?.isCollapsed) return;

    const mark = (e.target as HTMLElement).closest<HTMLElement>('mark[data-highlight-id]');
    if (!mark) {
      setActive(null);
      return;
    }
    setPending(null);
    setErrorKey(null);
    setActive({
      id: mark.dataset.highlightId!,
      rect: mark.getBoundingClientRect(),
    });
  };

  const onSaveNote = (content: string) => {
    if (!active) return;
    const onError = () => setErrorKey('generic');

    if (activeNote) {
      updateNote.mutate({ id: activeNote.id, content }, { onError });
    } else {
      createNote.mutate({ content, articleId, highlightId: active.id }, { onError });
    }
  };

  const onPick = (color: string) => {
    if (!pending) return;

    createHighlight.mutate(
      {
        startPos: pending.startPos,
        endPos: pending.endPos,
        // The server compares this against its own slice, so it must come
        // from the same markdown the offsets were measured in.
        text: content.slice(pending.startPos, pending.endPos),
        color,
      },
      {
        onSuccess: () => {
          window.getSelection()?.removeAllRanges();
          setPending(null);
        },
        onError: (error) => {
          const code = errorCodeOf(error);
          if (code === 'HIGHLIGHT_OVERLAPS_EXISTING') setErrorKey('overlaps');
          else if (code === 'HIGHLIGHT_ANCHOR_MISMATCH') setErrorKey('stale');
          else setErrorKey('generic');
          setPending(null);
        },
      },
    );
  };

  return (
    <div className="relative">
      {errorKey && (
        <p role="status" className="mb-3 text-sm text-red-600 dark:text-red-400">
          {t(`errors.${errorKey}`)}
        </p>
      )}

      <div ref={containerRef} onMouseUp={capture} onKeyUp={capture} onClick={onContentClick}>
        <MarkdownContent content={content} highlights={highlights} />
      </div>

      {pending && (
        <HighlightToolbar
          rect={pending.rect}
          disabled={createHighlight.isPending}
          onPick={onPick}
        />
      )}

      {active && (
        <HighlightPopover
          key={active.id}
          rect={active.rect}
          note={activeNote}
          busy={
            createNote.isPending ||
            updateNote.isPending ||
            deleteNote.isPending ||
            deleteHighlight.isPending
          }
          onSaveNote={onSaveNote}
          onRemoveNote={() =>
            activeNote &&
            deleteNote.mutate(activeNote.id, { onError: () => setErrorKey('generic') })
          }
          onDeleteHighlight={() =>
            deleteHighlight.mutate(active.id, {
              onSuccess: () => setActive(null),
              onError: () => setErrorKey('generic'),
            })
          }
          onClose={() => setActive(null)}
        />
      )}
    </div>
  );
}
