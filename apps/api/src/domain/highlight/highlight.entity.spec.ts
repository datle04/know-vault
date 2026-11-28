import { describe, it, expect } from 'vitest';
import { Highlight } from './highlight.entity.js';

const content = 'A B-tree keeps data sorted and allows searches in log time.';

const props = {
  id: 'hl-1',
  articleId: 'art-1',
  startPos: 2,
  endPos: 8,
  text: 'B-tree',
};

describe('Highlight', () => {
  describe('create', () => {
    it('builds a highlight with the default color', () => {
      const highlight = Highlight.create(props);
      expect(highlight.color).toBe('yellow');
      expect(highlight.startPos).toBe(2);
      expect(highlight.endPos).toBe(8);
      expect(highlight.createdAt).toBeInstanceOf(Date);
    });

    it('accepts an explicit color', () => {
      expect(Highlight.create({ ...props, color: 'blue' }).color).toBe('blue');
    });

    it('rejects an unknown color', () => {
      expect(() => Highlight.create({ ...props, color: 'orange' })).toThrow(
        'Invalid highlight color',
      );
    });

    it('rejects text shorter than the range', () => {
      expect(() => Highlight.create({ ...props, text: 'B-tr' })).toThrow(
        '4 characters but the range spans 6',
      );
    });

    // Rendered text loses markdown syntax, so its length drifts from the source range.
    it('rejects rendered text against source offsets', () => {
      expect(() =>
        Highlight.create({ ...props, startPos: 0, endPos: 10, text: 'B-tree' }),
      ).toThrow('range spans 10');
    });

    it('delegates range validation to the value object', () => {
      expect(() =>
        Highlight.create({ ...props, startPos: 8, endPos: 2 }),
      ).toThrow('greater than');
    });
  });

  describe('matchesContent', () => {
    it('is true when the offsets still span the cached text', () => {
      expect(Highlight.create(props).matchesContent(content)).toBe(true);
    });

    it('is false when the content shifted', () => {
      const shifted = `Note. ${content}`;
      expect(Highlight.create(props).matchesContent(shifted)).toBe(false);
    });

    it('is false when the range runs past the end of the content', () => {
      const highlight = Highlight.create({
        ...props,
        startPos: 54,
        endPos: 60,
        text: ' time.',
      });
      expect(highlight.matchesContent('short')).toBe(false);
    });
  });

  describe('overlaps', () => {
    const base = Highlight.create(props); // [2, 8)

    it('is true for an overlapping range on the same article', () => {
      const other = Highlight.create({
        ...props,
        id: 'hl-2',
        startPos: 7,
        endPos: 12,
        text: 'e kee',
      });
      expect(base.overlaps(other)).toBe(true);
    });

    it('is false for an adjacent range', () => {
      const other = Highlight.create({
        ...props,
        id: 'hl-2',
        startPos: 8,
        endPos: 13,
        text: ' keep',
      });
      expect(base.overlaps(other)).toBe(false);
    });

    it('is false for the same range on a different article', () => {
      const other = Highlight.create({
        ...props,
        id: 'hl-2',
        articleId: 'art-2',
      });
      expect(base.overlaps(other)).toBe(false);
    });
  });

  describe('reconstitute', () => {
    it('restores a stored row', () => {
      const createdAt = new Date('2026-11-01T00:00:00Z');
      const highlight = Highlight.reconstitute({
        ...props,
        color: 'pink',
        createdAt,
      });
      expect(highlight.color).toBe('pink');
      expect(highlight.createdAt).toBe(createdAt);
      expect(highlight.text).toBe('B-tree');
    });

    it('throws when a stored row is internally inconsistent', () => {
      expect(() =>
        Highlight.reconstitute({
          ...props,
          text: 'B-tr',
          color: 'yellow',
          createdAt: new Date(),
        }),
      ).toThrow('range spans 6');
    });
  });
});
