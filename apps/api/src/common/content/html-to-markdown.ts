import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

/**
 * Converts Readability's cleaned article HTML into Markdown.
 *
 * Readability's own `textContent` concatenates text nodes without inserting any
 * separator at block boundaries. A heading between two paragraphs therefore comes
 * out as `...full sizeProblemWhen solving...`, which corrupts word boundaries —
 * and with them the full-text search tokens, the word count, the chunk boundaries
 * and the text the AI pipeline is prompted with. Markdown keeps the block
 * structure, so Markdown is what we store.
 */
export function htmlToMarkdown(html: string): string {
  const turndown = new TurndownService({
    headingStyle: 'atx', // "## Heading" rather than the underlined form
    codeBlockStyle: 'fenced', // fences keep the language label
    bulletListMarker: '-',
    emDelimiter: '_',
  });

  // Without this plugin Turndown has no rule for <table>, and falls back to
  // emitting the cells' text with nothing between them — the same gluing bug in
  // miniature.
  turndown.use(gfm);

  // Readability leaves these on some sites; they carry no article content.
  turndown.remove(['script', 'style', 'noscript', 'iframe']);

  return turndown.turndown(html).trim();
}

/**
 * Counts words in Markdown. Syntax tokens such as `#` and `-` cause a small
 * overcount. That is accepted: the alternative, counting Readability's
 * textContent, undercounts badly whenever block boundaries glue words together.
 */
export function countWords(markdown: string): number {
  return markdown.split(/\s+/).filter((word) => word.length > 0).length;
}

/** A blank line separates blocks. Content without one lost its structure. */
export function hasBlockStructure(content: string): boolean {
  return /\n[ \t]*\n/.test(content);
}
