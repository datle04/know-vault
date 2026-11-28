/** Closed set of highlight colors. The array is the source of truth; the type derives from it. */
export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const DEFAULT_HIGHLIGHT_COLOR: HighlightColor = 'yellow';

export function isHighlightColor(value: string): value is HighlightColor {
  return (HIGHLIGHT_COLORS as readonly string[]).includes(value);
}

/** Throws on an unknown color: the set is closed and only our own code writes it. */
export function toHighlightColor(value: string): HighlightColor {
  if (!isHighlightColor(value)) {
    throw new Error(`Invalid highlight color: ${value}`);
  }
  return value;
}
