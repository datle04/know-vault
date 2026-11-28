import {
  DEFAULT_HIGHLIGHT_COLOR,
  HighlightColor,
  toHighlightColor,
} from './highlight-color.js';
import { HighlightRange } from './highlight-range.vo.js';

export interface CreateHighlightProps {
  id: string;
  articleId: string;
  startPos: number;
  endPos: number;
  text: string;
  color?: string;
}

export interface ReconstituteHighlightProps {
  id: string;
  articleId: string;
  startPos: number;
  endPos: number;
  text: string;
  color: string;
  createdAt: Date;
}

export class Highlight {
  readonly id: string;
  readonly articleId: string;
  readonly range: HighlightRange;
  readonly text: string;
  readonly color: HighlightColor;
  readonly createdAt: Date;

  private constructor(props: {
    id: string;
    articleId: string;
    range: HighlightRange;
    text: string;
    color: HighlightColor;
    createdAt: Date;
  }) {
    this.id = props.id;
    this.articleId = props.articleId;
    this.range = props.range;
    this.text = props.text;
    this.color = props.color;
    this.createdAt = props.createdAt;
  }

  static create(props: CreateHighlightProps): Highlight {
    const range = HighlightRange.create(props.startPos, props.endPos);
    const color =
      props.color === undefined
        ? DEFAULT_HIGHLIGHT_COLOR
        : toHighlightColor(props.color);
    Highlight.assertTextSpansRange(props.text, range);

    return new Highlight({
      id: props.id,
      articleId: props.articleId,
      range,
      text: props.text,
      color,
      createdAt: new Date(),
    });
  }

  static reconstitute(props: ReconstituteHighlightProps): Highlight {
    const range = HighlightRange.create(props.startPos, props.endPos);
    Highlight.assertTextSpansRange(props.text, range);

    return new Highlight({
      id: props.id,
      articleId: props.articleId,
      range,
      text: props.text,
      color: toHighlightColor(props.color),
      createdAt: props.createdAt,
    });
  }

  /** Catches offsets and text taken from different coordinate spaces. */
  private static assertTextSpansRange(text: string, range: HighlightRange) {
    if (text.length !== range.length) {
      throw new Error(
        `Highlight text is ${text.length} characters but the range spans ${range.length}`,
      );
    }
  }

  /** False when the article's content changed under a stored offset. */
  matchesContent(content: string): boolean {
    return this.range.slice(content) === this.text;
  }

  overlaps(other: Highlight): boolean {
    return (
      this.articleId === other.articleId && this.range.overlaps(other.range)
    );
  }

  get startPos(): number {
    return this.range.startPos;
  }

  get endPos(): number {
    return this.range.endPos;
  }
}
