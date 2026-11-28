export const MAX_HIGHLIGHT_LENGTH = 10_000;

/** Half-open character range [startPos, endPos) into an article's markdown. */
export class HighlightRange {
  private constructor(
    readonly startPos: number,
    readonly endPos: number,
  ) {}

  static create(startPos: number, endPos: number): HighlightRange {
    if (!Number.isInteger(startPos) || !Number.isInteger(endPos)) {
      throw new Error('Highlight offsets must be integers');
    }
    if (startPos < 0) {
      throw new Error('Highlight startPos must not be negative');
    }
    if (endPos <= startPos) {
      throw new Error('Highlight endPos must be greater than startPos');
    }
    if (endPos - startPos > MAX_HIGHLIGHT_LENGTH) {
      throw new Error(
        `Highlight must not exceed ${MAX_HIGHLIGHT_LENGTH} characters`,
      );
    }
    return new HighlightRange(startPos, endPos);
  }

  get length(): number {
    return this.endPos - this.startPos;
  }

  /** Adjacent ranges do not overlap: [0,5) and [5,10) are distinct. */
  overlaps(other: HighlightRange): boolean {
    return this.startPos < other.endPos && other.startPos < this.endPos;
  }

  contains(other: HighlightRange): boolean {
    return this.startPos <= other.startPos && other.endPos <= this.endPos;
  }

  equals(other: HighlightRange): boolean {
    return this.startPos === other.startPos && this.endPos === other.endPos;
  }

  slice(content: string): string {
    return content.slice(this.startPos, this.endPos);
  }
}
