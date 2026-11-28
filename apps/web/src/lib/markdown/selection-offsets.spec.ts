import { describe, it, expect, beforeEach } from 'vitest';
import { rangeToSourceRange } from './selection-offsets';

// Mirrors what the rehype plugin emits: one text node per [data-src-start].
function build(html: string): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.replaceChildren(container);
  return container;
}

const spans =
  '<p><span data-src-start="0">A </span><strong><span data-src-start="4">B-tree</span></strong><span data-src-start="12"> keeps</span></p>';

describe('rangeToSourceRange', () => {
  let container: HTMLElement;

  beforeEach(() => {
    container = build(spans);
  });

  const textIn = (selector: string) => container.querySelector(selector)!.firstChild as Text;

  it('maps a selection inside one span', () => {
    const node = textIn('[data-src-start="4"]');
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 6);

    expect(rangeToSourceRange(range, container)).toEqual({
      startPos: 4,
      endPos: 10,
    });
  });

  it('maps a partial selection inside one span', () => {
    const node = textIn('[data-src-start="0"]');
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, 1);

    expect(rangeToSourceRange(range, container)).toEqual({
      startPos: 0,
      endPos: 1,
    });
  });

  // Source offsets skip the ** markers, so the range covers them implicitly.
  it('maps a selection spanning inline markup', () => {
    const range = document.createRange();
    range.setStart(textIn('[data-src-start="0"]'), 0);
    range.setEnd(textIn('[data-src-start="12"]'), 6);

    expect(rangeToSourceRange(range, container)).toEqual({
      startPos: 0,
      endPos: 18,
    });
  });

  it('resolves an element boundary to its first and last text node', () => {
    const paragraph = container.querySelector('p')!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);

    expect(rangeToSourceRange(range, container)).toEqual({
      startPos: 0,
      endPos: 18,
    });
  });

  it('returns null for a collapsed range', () => {
    const node = textIn('[data-src-start="4"]');
    const range = document.createRange();
    range.setStart(node, 2);
    range.setEnd(node, 2);

    expect(rangeToSourceRange(range, container)).toBeNull();
  });

  it('returns null when the selection leaves the container', () => {
    const outside = document.createElement('p');
    outside.textContent = 'elsewhere';
    document.body.appendChild(outside);

    const range = document.createRange();
    range.setStart(textIn('[data-src-start="0"]'), 0);
    range.setEnd(outside.firstChild as Text, 4);

    expect(rangeToSourceRange(range, container)).toBeNull();
  });

  it('returns null for text with no source anchor', () => {
    const bare = build('<p>no anchors here</p>');
    const range = document.createRange();
    range.setStart(bare.querySelector('p')!.firstChild as Text, 0);
    range.setEnd(bare.querySelector('p')!.firstChild as Text, 2);

    expect(rangeToSourceRange(range, bare)).toBeNull();
  });
});
