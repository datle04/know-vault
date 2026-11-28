'use client';

import { useTranslations } from 'next-intl';
import { HIGHLIGHT_CLASSES } from '@/lib/highlight-colors';

interface HighlightToolbarProps {
  rect: DOMRect;
  disabled: boolean;
  onPick: (color: string) => void;
}

export function HighlightToolbar({ rect, disabled, onPick }: HighlightToolbarProps) {
  const t = useTranslations('articles.reader.highlights');

  return (
    <div
      role="toolbar"
      aria-label={t('create')}
      // Keeps the selection alive: mousedown on a button would clear it.
      onMouseDown={(e) => e.preventDefault()}
      className="fixed z-20 flex -translate-x-1/2 -translate-y-full gap-1 rounded-lg
                 border border-gray-200 bg-white p-1 shadow-lg
                 dark:border-gray-700 dark:bg-gray-800"
      style={{ left: rect.left + rect.width / 2, top: rect.top - 8 }}
    >
      {Object.keys(HIGHLIGHT_CLASSES).map((color) => (
        <button
          key={color}
          type="button"
          disabled={disabled}
          onClick={() => onPick(color)}
          aria-label={t(`colors.${color}`)}
          title={t(`colors.${color}`)}
          className={`h-6 w-6 rounded-full border border-gray-300 disabled:opacity-50
                      dark:border-gray-600 ${HIGHLIGHT_CLASSES[color]}`}
        />
      ))}
    </div>
  );
}
