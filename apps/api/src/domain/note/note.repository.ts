import { Note } from './note.entity.js';

export const NOTE_REPOSITORY = 'NOTE_REPOSITORY';

/** List projection — a note plus what it points at. */
export interface NoteSummary {
  id: string;
  content: string;
  articleId: string | null;
  articleTitle: string | null;
  highlightId: string | null;
  concepts: { id: string; name: string; source: string }[];
  createdAt: Date;
  updatedAt: Date;
}

export interface NoteFilters {
  articleId?: string;
  conceptId?: string;
}

export type NoteSaveResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'FORBIDDEN_REFERENCE' | 'HIGHLIGHT_ALREADY_ANNOTATED';
    };

export interface INoteRepository {
  findByIdForUser(id: string, userId: string): Promise<Note | null>;
  findDetailForUser(id: string, userId: string): Promise<NoteSummary | null>;
  findAllByUser(userId: string, filters: NoteFilters): Promise<NoteSummary[]>;

  /**
   * Creates or updates, and syncs the tag rows.
   * Returns false when articleId, highlightId or a conceptId is not the user's.
   */
  /** Creates or updates, and syncs the tag rows. */
  save(note: Note, userId: string): Promise<NoteSaveResult>;

  /** False when the note does not exist or is not the user's. */
  delete(id: string, userId: string): Promise<boolean>;
}
