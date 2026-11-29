import { NoteTag, NoteTagSource } from './note-tag.js';

const MAX_CONTENT_LENGTH = 50_000;

export interface CreateNoteProps {
  id: string;
  userId: string;
  content: string;
  articleId?: string | null;
  highlightId?: string | null;
  conceptIds?: string[];
}

export interface ReconstituteNoteProps {
  id: string;
  userId: string;
  content: string;
  articleId: string | null;
  highlightId: string | null;
  tags: NoteTag[];
  createdAt: Date;
  updatedAt: Date;
}

export class Note {
  readonly id: string;
  readonly userId: string;
  readonly articleId: string | null;
  readonly highlightId: string | null;
  readonly createdAt: Date;

  private _content: string;
  private _tags: NoteTag[];

  private constructor(props: ReconstituteNoteProps) {
    this.id = props.id;
    this.userId = props.userId;
    this.articleId = props.articleId;
    this.highlightId = props.highlightId;
    this.createdAt = props.createdAt;
    this._content = props.content;
    this._tags = props.tags;
  }

  static create(props: CreateNoteProps): Note {
    const content = Note.validateContent(props.content);
    const highlightId = props.highlightId ?? null;
    const articleId = props.articleId ?? null;

    // A highlight always lives on an article, so a note on one must name it.
    // The service fills articleId from the highlight row.
    if (highlightId !== null && articleId === null) {
      throw new Error('A note on a highlight must also reference its article');
    }

    const now = new Date();
    return new Note({
      id: props.id,
      userId: props.userId,
      content,
      articleId,
      highlightId,
      tags: Note.uniqueTags(
        (props.conceptIds ?? []).map((conceptId) => ({
          conceptId,
          source: 'USER_CREATED' as const,
        })),
      ),
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: ReconstituteNoteProps): Note {
    return new Note(props);
  }

  get content(): string {
    return this._content;
  }

  /** Copy, so callers cannot mutate the entity's tags. */
  get tags(): NoteTag[] {
    return [...this._tags];
  }

  editContent(content: string): void {
    this._content = Note.validateContent(content);
  }

  /** Re-tagging an already tagged concept upgrades its source instead of duplicating. */
  tag(conceptId: string, source: NoteTagSource = 'USER_CREATED'): void {
    const existing = this._tags.find((t) => t.conceptId === conceptId);
    if (existing) {
      this._tags = this._tags.map((t) =>
        t.conceptId === conceptId ? { conceptId, source } : t,
      );
      return;
    }
    this._tags = [...this._tags, { conceptId, source }];
  }

  untag(conceptId: string): void {
    this._tags = this._tags.filter((t) => t.conceptId !== conceptId);
  }

  /**
   * Replace the whole tag set. Used by PATCH when conceptIds is sent.
   * Provenance is sticky: a concept the AI first suggested stays marked as
   * confirmed, which is what makes suggestion precision measurable.
   */
  replaceConcepts(conceptIds: string[]): void {
    const previous = new Map(this._tags.map((t) => [t.conceptId, t.source]));

    this._tags = Note.uniqueTags(
      conceptIds.map((conceptId) => {
        const prior = previous.get(conceptId);
        const source: NoteTagSource =
          prior === undefined || prior === 'USER_CREATED'
            ? 'USER_CREATED'
            : 'USER_CONFIRMED';
        return { conceptId, source };
      }),
    );
  }

  /** Adds AI suggestions without ever downgrading a tag the user already owns. */
  suggestConcepts(conceptIds: string[]): void {
    const known = new Set(this._tags.map((t) => t.conceptId));
    const added = conceptIds
      .filter((id) => !known.has(id))
      .map((conceptId) => ({ conceptId, source: 'AI_SUGGESTED' as const }));

    this._tags = Note.uniqueTags([...this._tags, ...added]);
  }

  private static validateContent(content: string): string {
    const trimmed = content.trim();
    if (trimmed.length === 0) {
      throw new Error('Note content cannot be empty');
    }
    if (trimmed.length > MAX_CONTENT_LENGTH) {
      throw new Error(`Note content exceeds ${MAX_CONTENT_LENGTH} characters`);
    }
    return trimmed;
  }

  private static uniqueTags(tags: NoteTag[]): NoteTag[] {
    const byConcept = new Map(tags.map((t) => [t.conceptId, t]));
    return [...byConcept.values()];
  }
}
