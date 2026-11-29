import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createId } from '@paralleldrive/cuid2';
import {
  INoteRepository,
  NOTE_REPOSITORY,
  NoteSaveResult,
} from '../../domain/note/note.repository.js';
import {
  CONCEPT_REPOSITORY,
  IConceptRepository,
} from '../../domain/concept/concept.repository.js';
import { Note } from '../../domain/note/note.entity.js';
import { CreateNoteDto } from './dto/create-note.dto.js';
import { UpdateNoteDto } from './dto/update-note.dto.js';
import { ListNotesQueryDto } from './dto/list-notes-query.dto.js';
import { NoteConceptSuggester } from './note-concept-suggester.service.js';

@Injectable()
export class NotesService {
  private readonly logger = new Logger(NotesService.name);

  constructor(
    @Inject(NOTE_REPOSITORY)
    private readonly notes: INoteRepository,
    @Inject(CONCEPT_REPOSITORY)
    private readonly concepts: IConceptRepository,
    private readonly suggester: NoteConceptSuggester,
  ) {}

  async findAll(userId: string, query: ListNotesQueryDto) {
    const notes = await this.notes.findAllByUser(userId, query);
    return { notes, total: notes.length };
  }

  async findOne(id: string, userId: string) {
    const note = await this.notes.findDetailForUser(id, userId);
    if (!note) throw new NotFoundException({ errorCode: 'NOTE_NOT_FOUND' });
    return note;
  }

  async create(dto: CreateNoteDto, userId: string) {
    const note = Note.create({
      id: createId(),
      userId,
      content: dto.content,
      articleId: dto.articleId,
      highlightId: dto.highlightId,
      conceptIds: dto.conceptIds,
    });

    // Synchronous: the note comes back already carrying its suggestions, so the
    // client needs no second request. suggest() swallows its own failures.
    const suggested = await this.suggester.suggest(
      note.content,
      userId,
      note.articleId,
    );
    note.suggestConcepts(suggested);

    this.assertSaved(await this.notes.save(note, userId));

    return this.findOne(note.id, userId);
  }

  async update(id: string, dto: UpdateNoteDto, userId: string) {
    const note = await this.notes.findByIdForUser(id, userId);
    if (!note) throw new NotFoundException({ errorCode: 'NOTE_NOT_FOUND' });

    if (dto.content !== undefined) note.editContent(dto.content);
    if (dto.conceptIds !== undefined) note.replaceConcepts(dto.conceptIds);

    this.assertSaved(await this.notes.save(note, userId));

    return this.findOne(id, userId);
  }

  async delete(id: string, userId: string) {
    const deleted = await this.notes.delete(id, userId);
    if (!deleted) throw new NotFoundException({ errorCode: 'NOTE_NOT_FOUND' });

    // Removing the note drops its NoteConcept rows, which can orphan concepts
    // the same way deleting an article does. See ADR-0012.
    const removed = await this.concepts.deleteOrphaned(userId);
    if (removed > 0) {
      this.logger.log(
        `Removed ${removed} orphaned concept(s) after deleting note ${id}`,
      );
    }
  }

  private assertSaved(result: NoteSaveResult): void {
    if (result.ok) return;

    if (result.reason === 'HIGHLIGHT_ALREADY_ANNOTATED') {
      throw new ConflictException({
        errorCode: 'HIGHLIGHT_ALREADY_ANNOTATED',
      });
    }

    // 404, not 403: a reference that is not this user's must not be
    // distinguishable from one that does not exist.
    throw new NotFoundException({ errorCode: 'NOTE_REFERENCE_NOT_FOUND' });
  }
}
