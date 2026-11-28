import { Highlight } from '../../domain/highlight/highlight.entity.js';
import { HighlightColor } from '../../domain/highlight/highlight-color.js';

export interface HighlightResponse {
  id: string;
  articleId: string;
  startPos: number;
  endPos: number;
  text: string;
  color: HighlightColor;
  createdAt: Date;
}

/** Shared by the highlights endpoints and the article detail response. */
export function toHighlightResponse(highlight: Highlight): HighlightResponse {
  return {
    id: highlight.id,
    articleId: highlight.articleId,
    startPos: highlight.startPos,
    endPos: highlight.endPos,
    text: highlight.text,
    color: highlight.color,
    createdAt: highlight.createdAt,
  };
}
