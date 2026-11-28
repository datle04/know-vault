import { Highlight } from './highlight.entity.js';

export const HIGHLIGHT_REPOSITORY = 'HIGHLIGHT_REPOSITORY';

export type HighlightCreateResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'ARTICLE_NOT_FOUND' | 'ANCHOR_MISMATCH' | 'OVERLAPS_EXISTING';
    };

export interface IHighlightRepository {
  /**
   * Checks ownership, anchor and overlap before inserting.
   * ARTICLE_NOT_FOUND also covers an article belonging to another user.
   */
  create(highlight: Highlight, userId: string): Promise<HighlightCreateResult>;

  findAllByArticle(articleId: string, userId: string): Promise<Highlight[]>;

  /** False when the highlight does not exist or its article is not the user's. */
  delete(id: string, userId: string): Promise<boolean>;
}
