/** Where a note↔concept tag came from. Mirrors the LinkSource enum in the schema. */
export type NoteTagSource = 'AI_SUGGESTED' | 'USER_CREATED' | 'USER_CONFIRMED';

export interface NoteTag {
  conceptId: string;
  source: NoteTagSource;
}
