import type { Element, Nodes, Parents, Root, Text } from 'hast';
import { segmentTextNode, type HighlightRef, type Segment } from './highlight-segments';
import { DEFAULT_HIGHLIGHT_CLASS, HIGHLIGHT_CLASSES } from '../highlight-colors';

export interface RehypeHighlightsOptions {
  highlights: readonly HighlightRef[];
}

/**
 * Wraps every text node in a span carrying its markdown source offset, and
 * turns the covered parts into <mark>. Both directions of the anchoring
 * depend on these offsets; see ADR-0015.
 */
export function rehypeHighlights(options: RehypeHighlightsOptions) {
  return (tree: Root): void => {
    visitParents(tree, options.highlights);
  };
}

function visitParents(node: Parents, highlights: readonly HighlightRef[]): void {
  const next: Nodes[] = [];

  for (const child of node.children) {
    if (child.type === 'text') {
      next.push(...expandText(child, highlights));
      continue;
    }
    if (child.type === 'element') visitParents(child, highlights);
    next.push(child);
  }

  node.children = next as Parents['children'];
}

function expandText(node: Text, highlights: readonly HighlightRef[]): Nodes[] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;

  // Escapes and character references break the 1:1 mapping between source
  // offsets and string indexes. Leave such nodes alone rather than mis-slice.
  if (start === undefined || end === undefined || end - start !== node.value.length) {
    return [node];
  }

  return segmentTextNode(start, end, highlights).map((segment) =>
    toElement(segment, node.value, start),
  );
}

function toElement(segment: Segment, value: string, nodeStart: number): Element {
  const text: Text = {
    type: 'text',
    value: value.slice(segment.start - nodeStart, segment.end - nodeStart),
  };

  if (!segment.highlight) {
    return {
      type: 'element',
      tagName: 'span',
      properties: { 'data-src-start': String(segment.start) },
      children: [text],
    };
  }

  return {
    type: 'element',
    tagName: 'mark',
    properties: {
      'data-src-start': String(segment.start),
      'data-highlight-id': segment.highlight.id,
      className: [
        HIGHLIGHT_CLASSES[segment.highlight.color] ?? DEFAULT_HIGHLIGHT_CLASS,
        'rounded-sm',
        'text-inherit',
        'cursor-pointer',
      ],
    },
    children: [text],
  };
}
