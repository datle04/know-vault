export interface HighlightRef {
  id: string;
  startPos: number;
  endPos: number;
  color: string;
}

/** A slice of one text node, carrying the highlight covering it if any. */
export interface Segment {
  start: number;
  end: number;
  highlight: HighlightRef | null;
}

/**
 * Cuts [nodeStart, nodeEnd) into contiguous segments at highlight boundaries.
 * Offsets are markdown source offsets, half-open, as on the server.
 */
export function segmentTextNode(
  nodeStart: number,
  nodeEnd: number,
  highlights: readonly HighlightRef[],
): Segment[] {
  if (nodeEnd <= nodeStart) return [];

  const covering = highlights
    .filter((h) => h.startPos < nodeEnd && nodeStart < h.endPos)
    .map((h) => ({
      start: Math.max(h.startPos, nodeStart),
      end: Math.min(h.endPos, nodeEnd),
      highlight: h,
    }))
    .sort((a, b) => a.start - b.start);

  const segments: Segment[] = [];
  let cursor = nodeStart;

  for (const piece of covering) {
    // The server rejects overlaps, but a stale cache could still hand us one.
    if (piece.end <= cursor) continue;
    const start = Math.max(piece.start, cursor);
    if (start > cursor) {
      segments.push({ start: cursor, end: start, highlight: null });
    }
    segments.push({ start, end: piece.end, highlight: piece.highlight });
    cursor = piece.end;
  }

  if (cursor < nodeEnd) {
    segments.push({ start: cursor, end: nodeEnd, highlight: null });
  }

  return segments;
}
