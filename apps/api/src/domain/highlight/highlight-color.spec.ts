import { describe, it, expect } from 'vitest';
import {
  HIGHLIGHT_COLORS,
  DEFAULT_HIGHLIGHT_COLOR,
  isHighlightColor,
  toHighlightColor,
} from './highlight-color.js';

describe('HighlightColor', () => {
  it('accepts every color in the set', () => {
    for (const color of HIGHLIGHT_COLORS) {
      expect(isHighlightColor(color)).toBe(true);
      expect(toHighlightColor(color)).toBe(color);
    }
  });

  it('rejects an unknown color', () => {
    expect(isHighlightColor('orange')).toBe(false);
    expect(() => toHighlightColor('orange')).toThrow('Invalid highlight color');
  });

  it('rejects a case variant', () => {
    expect(() => toHighlightColor('Yellow')).toThrow();
  });

  // The schema default is a literal; this guards it against drift.
  it('default color matches the schema default', () => {
    expect(DEFAULT_HIGHLIGHT_COLOR).toBe('yellow');
  });
});
