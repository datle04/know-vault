'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { rehypeHighlights } from '@/lib/markdown/rehype-highlights';
import type { HighlightRef } from '@/lib/markdown/highlight-segments';

interface MarkdownContentProps {
  content: string;
  highlights?: readonly HighlightRef[];
}

/**
 * Renders stored Markdown with the project's own typography. Used for article content and for note bodies.
 *
 * `rehype-raw` is deliberately absent. Without it react-markdown drops raw HTML
 * instead of rendering it, which is what stops the pasted-content save path from
 * becoming an XSS hole — the web save form accepts whatever a user types and the
 * backend stores it unsanitised. Adding that plugin would make stored content
 * executable.
 */
export function MarkdownContent({ content, highlights = [] }: MarkdownContentProps) {
  return (
    <div
      className="prose prose-gray max-w-none dark:prose-invert
                 prose-headings:font-semibold prose-a:text-blue-600
                 dark:prose-a:text-blue-400 prose-img:rounded-lg"
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlights, { highlights }]]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
