import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MarkdownContent } from './MarkdownContent';

const content = 'A **B-tree** keeps data sorted.';

describe('MarkdownContent', () => {
  it('renders markdown without highlights', () => {
    const { container } = render(<MarkdownContent content={content} />);

    expect(screen.getByText('B-tree').tagName).toBe('SPAN');
    expect(container.querySelector('strong')).not.toBeNull();
    expect(container.querySelectorAll('mark')).toHaveLength(0);
  });

  it('marks the source range a highlight covers', () => {
    // 'B-tree' sits at [4, 10) of the source, inside the ** markers.
    render(
      <MarkdownContent
        content={content}
        highlights={[{ id: 'hl-1', startPos: 4, endPos: 10, color: 'yellow' }]}
      />,
    );

    const mark = screen.getByText('B-tree');
    expect(mark.tagName).toBe('MARK');
    expect(mark.getAttribute('data-highlight-id')).toBe('hl-1');
    expect(mark.getAttribute('data-src-start')).toBe('4');
  });

  it('splits a text node at the highlight boundary', () => {
    const { container } = render(
      <MarkdownContent
        content="plain words here"
        highlights={[{ id: 'hl-1', startPos: 6, endPos: 11, color: 'blue' }]}
      />,
    );

    expect(screen.getByText('words').tagName).toBe('MARK');
    expect(container.textContent).toBe('plain words here');
  });

  it('carries the source offset on every text node', () => {
    const { container } = render(<MarkdownContent content="hello" />);

    const span = container.querySelector('[data-src-start]');
    expect(span?.getAttribute('data-src-start')).toBe('0');
  });
});
