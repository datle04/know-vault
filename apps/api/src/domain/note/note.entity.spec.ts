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

  describe('replaceConcepts', () => {
    it('tags new concepts as user created', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.replaceConcepts(['c1', 'c2']);

      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CREATED' },
        { conceptId: 'c2', source: 'USER_CREATED' },
      ]);
    });

    it('confirms a suggestion that the user keeps', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.suggestConcepts(['c1']);
      note.replaceConcepts(['c1']);

      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CONFIRMED' },
      ]);
    });

    // Rejection: a suggestion left out of the payload is dropped.
    it('drops a suggestion the user leaves out', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.suggestConcepts(['c1', 'c2']);
      note.replaceConcepts(['c1']);

      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CONFIRMED' },
      ]);
    });

    // Provenance is sticky: the AI origin is what makes precision measurable.
    it('keeps a confirmed tag confirmed on a later edit', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.suggestConcepts(['c1']);
      note.replaceConcepts(['c1']);
      note.replaceConcepts(['c1', 'c2']);

      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CONFIRMED' },
        { conceptId: 'c2', source: 'USER_CREATED' },
      ]);
    });

    it('removes every tag when sent an empty list', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.suggestConcepts(['c2']);
      note.replaceConcepts([]);

      expect(note.tags).toEqual([]);
    });

    it('ignores duplicates in the payload', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.replaceConcepts(['c1', 'c1']);

      expect(note.tags).toHaveLength(1);
    });
  });

  describe('suggestConcepts', () => {
    it('adds suggestions alongside user tags', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.suggestConcepts(['c2']);

      expect(note.tags).toEqual([
        { conceptId: 'c1', source: 'USER_CREATED' },
        { conceptId: 'c2', source: 'AI_SUGGESTED' },
      ]);
    });

    it('never downgrades a concept the user already chose', () => {
      const note = Note.create({ ...props, conceptIds: ['c1'] });
      note.suggestConcepts(['c1']);

      expect(note.tags).toEqual([{ conceptId: 'c1', source: 'USER_CREATED' }]);
    });

    it('is idempotent', () => {
      const note = Note.create({ ...props, conceptIds: [] });
      note.suggestConcepts(['c1']);
      note.suggestConcepts(['c1']);

      expect(note.tags).toHaveLength(1);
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
