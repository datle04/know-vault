import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { NotesService } from './notes.service.js';
import { NOTE_REPOSITORY } from '../../domain/note/note.repository.js';
import { CONCEPT_REPOSITORY } from '../../domain/concept/concept.repository.js';
import { Note } from '../../domain/note/note.entity.js';
import { NoteConceptSuggester } from './note-concept-suggester.service.js';

const mockNotes = {
  findByIdForUser: vi.fn(),
  findDetailForUser: vi.fn(),
  findAllByUser: vi.fn(),
  save: vi.fn(),
  delete: vi.fn(),
};

const mockConcepts = {
  deleteOrphaned: vi.fn(),
};

const mockSuggester = {
  suggest: vi.fn(),
};

const detail = { id: 'note-1', content: 'A note', concepts: [] };

describe('NotesService', () => {
  let service: NotesService;

  beforeEach(async () => {
    vi.resetAllMocks();
    mockNotes.save.mockResolvedValue({ ok: true });
    mockNotes.findDetailForUser.mockResolvedValue(detail);
    mockConcepts.deleteOrphaned.mockResolvedValue(0);
    mockSuggester.suggest.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotesService,
        { provide: NOTE_REPOSITORY, useValue: mockNotes },
        { provide: CONCEPT_REPOSITORY, useValue: mockConcepts },
        { provide: NoteConceptSuggester, useValue: mockSuggester },
      ],
    }).compile();

    service = module.get(NotesService);
  });

  describe('create()', () => {
    it('saves with the userId from the token, not the body', async () => {
      await service.create({ content: 'A note' }, 'user-1');

      const [note, userId] = mockNotes.save.mock.calls[0]!;
      expect(userId).toBe('user-1');
      expect((note as Note).userId).toBe('user-1');
    });

    it('returns the projection, not the entity', async () => {
      await expect(
        service.create({ content: 'A note' }, 'user-1'),
      ).resolves.toBe(detail);
    });

    it('maps a forbidden reference to 404, not 403', async () => {
      mockNotes.save.mockResolvedValue({
        ok: false,
        reason: 'FORBIDDEN_REFERENCE',
      });

      await expect(
        service.create({ content: 'A note', articleId: 'other' }, 'user-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('maps an already annotated highlight to 409', async () => {
      mockNotes.save.mockResolvedValue({
        ok: false,
        reason: 'HIGHLIGHT_ALREADY_ANNOTATED',
      });

      await expect(
        service.create(
          { content: 'A note', articleId: 'a-1', highlightId: 'hl-1' },
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('tags the note with the suggested concepts', async () => {
      mockSuggester.suggest.mockResolvedValue(['c1']);

      await service.create({ content: 'A note' }, 'user-1');

      const [note] = mockNotes.save.mock.calls[0]!;
      expect((note as Note).tags).toEqual([
        { conceptId: 'c1', source: 'AI_SUGGESTED' },
      ]);
    });

    it('keeps a user tag user-owned when the AI suggests it too', async () => {
      mockSuggester.suggest.mockResolvedValue(['c1']);

      await service.create({ content: 'A note', conceptIds: ['c1'] }, 'user-1');

      const [note] = mockNotes.save.mock.calls[0]!;
      expect((note as Note).tags).toEqual([
        { conceptId: 'c1', source: 'USER_CREATED' },
      ]);
    });
  });

  describe('update()', () => {
    it("throws when the note is not the user's", async () => {
      mockNotes.findByIdForUser.mockResolvedValue(null);

      await expect(
        service.update('note-1', { content: 'x' }, 'user-1'),
      ).rejects.toThrow(NotFoundException);
      expect(mockNotes.save).not.toHaveBeenCalled();
    });

    it('leaves content alone when only conceptIds are sent', async () => {
      const note = Note.create({
        id: 'note-1',
        userId: 'user-1',
        content: 'original',
      });
      mockNotes.findByIdForUser.mockResolvedValue(note);

      await service.update('note-1', { conceptIds: ['c1'] }, 'user-1');

      expect(note.content).toBe('original');
      expect(note.tags).toEqual([{ conceptId: 'c1', source: 'USER_CREATED' }]);
    });
  });

  describe('delete()', () => {
    it('sweeps orphaned concepts after deleting', async () => {
      mockNotes.delete.mockResolvedValue(true);

      await service.delete('note-1', 'user-1');

      expect(mockConcepts.deleteOrphaned).toHaveBeenCalledWith('user-1');
    });

    it("does not sweep when the note was not the user's", async () => {
      mockNotes.delete.mockResolvedValue(false);

      await expect(service.delete('note-1', 'user-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockConcepts.deleteOrphaned).not.toHaveBeenCalled();
    });
  });
});
