/** Class names are written out in full so Tailwind's scanner can see them. */
export const HIGHLIGHT_CLASSES: Record<string, string> = {
  yellow: 'bg-yellow-200/80 dark:bg-yellow-400/25',
  green: 'bg-green-200/80 dark:bg-green-400/25',
  blue: 'bg-blue-200/80 dark:bg-blue-400/25',
  pink: 'bg-pink-200/80 dark:bg-pink-400/25',
};

export const DEFAULT_HIGHLIGHT_CLASS = HIGHLIGHT_CLASSES.yellow!;
