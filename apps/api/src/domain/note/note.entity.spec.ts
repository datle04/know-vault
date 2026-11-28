import { describe, it, expect } from 'vitest';
import { Note } from './note.entity.js';

const props = {
  id: 'note-1',
  userId: 'user-1',
  content: 'A note about heaps',
};

describe('Note', () => {
  describe('create()', () => {
    it('trims content', () => {
      const note = Note.create({ ...props, content: '  spaced  ' });
      expect(note.content).toBe('spaced');
    });

    it('rejects content that is empty or whitespace only', () => {
      expect(() => Note.create({ ...props, content: '' })).toThrow();
      expect(() => Note.create({ ...props, content: '   \n ' })).toThrow();
    });

    it('rejects content over the length limit', () => {
      expect(() =>
        Note.create({ ...props, content: 'x'.repeat(50_001) }),
      ).toThrow();
    });

    it('requires an article when attached to a highlight', () => {
      expect(() => Note.create({ ...props, highlightId: 'hl-1' })).toThrow();
      expect(() =>
        Note.create({ ...props, highlightId: 'hl-1', articleId: 'a-1' }),
      ).not.toThrow();
    });

    it('tags given concepts as user-created and de-duplicates', () => {
      const note = Note.create({ ...props, conceptIds: ['c1', 'c2', 'c1'] });
      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CREATED' },
        { conceptId: 'c2', source: 'USER_CREATED' },
      ]);
    });
  });

  describe('tags', () => {
    it('does not expose its internal array', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.tags.push({ conceptId: 'c2', source: 'USER_CREATED' });
      expect(note.tags).toHaveLength(1);
    });

    it('upgrades the source instead of duplicating on re-tag', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.tag('c1', 'USER_CONFIRMED');
      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CONFIRMED' },
      ]);
    });

    it('untags', () => {
      const note = Note.create({ ...props, conceptIds: ['c1', 'c2'] });
      note.untag('c1');
      expect(note.tags).toEqual([{ conceptId: 'c2', source: 'USER_CREATED' }]);
    });

    it('keeps AI suggestions when user tags are replaced', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.tag('c9', 'AI_SUGGESTED');

      note.replaceUserTags(['c2']);

      expect(note.tags).toEqual([
        { conceptId: 'c9', source: 'AI_SUGGESTED' },
        { conceptId: 'c2', source: 'USER_CREATED' },
      ]);
    });
  });

  describe('editContent()', () => {
    it('validates the same way as create', () => {
      const note = Note.create(props);
      expect(() => note.editContent('  ')).toThrow();
      note.editContent('  updated  ');
      expect(note.content).toBe('updated');
    });
  });
});
