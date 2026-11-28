export interface SourceRange {
  startPos: number;
  endPos: number;
}

/** Maps a DOM selection back to markdown source offsets, or null if it cannot. */
export function selectionToSourceRange(
  selection: Selection | null,
  container: HTMLElement,
): SourceRange | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  return rangeToSourceRange(selection.getRangeAt(0), container);
}

export function rangeToSourceRange(range: Range, container: HTMLElement): SourceRange | null {
  if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null;
  }

  const startPos = boundaryOffset(range.startContainer, range.startOffset, 'start');
  const endPos = boundaryOffset(range.endContainer, range.endOffset, 'end');

  if (startPos === null || endPos === null || endPos <= startPos) return null;
  return { startPos, endPos };
}

/** On an element boundary the offset is a child index, not a character index. */
function boundaryOffset(node: Node, offset: number, side: 'start' | 'end'): number | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return textOffset(node as Text, offset);
  }

  const children = node.childNodes;
  const child = side === 'start' ? children[offset] : children[offset - 1];
  if (!child) return null;

  const text = side === 'start' ? firstText(child) : lastText(child);
  if (!text) return null;

  return textOffset(text, side === 'start' ? 0 : text.data.length);
}

function textOffset(node: Text, offset: number): number | null {
  const anchor = node.parentElement?.closest('[data-src-start]');
  // The rehype plugin emits exactly one text node per anchor, which is what
  // makes the character offset usable as a source offset.
  if (!anchor || anchor.firstChild !== node) return null;

  const base = Number(anchor.getAttribute('data-src-start'));
  return Number.isFinite(base) ? base + offset : null;
}

function firstText(node: Node): Text | null {
  if (node.nodeType === Node.TEXT_NODE) return node as Text;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  return walker.nextNode() as Text | null;
}

function lastText(node: Node): Text | null {
  if (node.nodeType === Node.TEXT_NODE) return node as Text;
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let last: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) last = n as Text;
  return last;
}
