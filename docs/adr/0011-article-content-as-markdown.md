# ADR-0011: Store Article Content as Markdown, Not Readability `textContent`

**Status:** Accepted  
**Date:** 2026-11-28  
**Deciders:** Đạt  
**Context:** Phase 5 — Notes + Highlights, PR 1 (article reader)

## Context

Phase 5 needs an article reader page: highlights have nowhere to live without
one. Building it exposed a defect in how article content had been stored since
Phase 3.

Both save paths stored Readability's `textContent`:

- `ExtensionService.extractFromHtml` returned `parsed.textContent` and discarded
  `parsed.content` (the cleaned HTML) entirely.
- The web save form sends whatever the user pasted into a textarea.

Readability's `textContent` concatenates text nodes **without inserting any
separator at block boundaries**. A heading between two paragraphs therefore
comes out glued to both neighbours. Measured across the three articles saved
from Medium:

| Article                                   | chars | `\n` | blank lines |
| ----------------------------------------- | ----- | ---- | ----------- |
| Javascript/Typescript Heap Implementation | 12424 | 0    | 0           |
| Min-Heap Implementation in Typescript     | 2788  | 0    | 0           |
| How to Work with Queues in TypeScript     | 33878 | 861  | 159         |

Excerpt from the first: `...view image in full sizeProblemWhen solving LeetCode
problems...` — `size` + `Problem` + `When` with nothing between them.

The third article kept its structure only because the source HTML happened to
carry whitespace between tags. In other words, the structure of
`Article.content` depended on incidental whitespace in the publisher's markup.

This was never only a rendering problem. Four downstream consumers were already
producing wrong results:

1. **Full-text search** (`to_tsvector('english', title || ' ' || content)`)
   tokenised `sizeProblemWhen` as one lexeme, so searching `problem` could not
   find the article. Exploration 1 Approach A was being benchmarked on corrupt
   input.
2. **`wordCount`** (`text.trim().split(/\s+/)`) counted each glued run as one
   word, undercounting.
3. **Chunking** (`content.split(/\n{2,}/)`) produced a single chunk for a 12 KB
   article, hence a single embedding — which would have made Phase 6 vector
   search useless for those rows.
4. **Concept and question extraction** prompted Gemini with an unstructured wall
   of text, and the cost of those calls was already paid.

## Decision

**`Article.content` stores Markdown, converted from Readability's cleaned HTML
with Turndown. The reader renders it with `react-markdown` and the project's own
typography.**

- `apps/api/src/common/content/html-to-markdown.ts` owns the conversion:
  `headingStyle: 'atx'`, `codeBlockStyle: 'fenced'`, `bulletListMarker: '-'`,
  the `turndown-plugin-gfm` plugin for tables and strikethrough, and
  `script`/`style`/`noscript`/`iframe` removed.
- `countWords` counts over the Markdown. Syntax tokens cause a small overcount;
  that is strictly better than the old undercount.
- `contentHash` now hashes the Markdown — the string actually stored, rather
  than a derived string that is thrown away.
- `MarkdownContent` (named `ArticleContent` until Phase 5 PR 5) renders with
  `remark-gfm` and Tailwind's `prose` classes.
  **`rehype-raw` is deliberately not used**, so raw HTML is dropped rather than
  rendered. The web save path accepts arbitrary pasted input and the backend
  stores it unsanitised; react-markdown's default behaviour is what keeps that
  from being an XSS hole.
- The web save path is unchanged. Plain text with blank lines is valid Markdown,
  so both paths produce something the same renderer handles.
- `chunkContent` moved out of `ArticleProcessorService` into
  `apps/api/src/common/content/chunk-content.ts` so the backfill script runs the
  identical logic instead of a copy.

## Alternatives Considered

### Alternative A: Block-aware plain text

Walk the DOM of `parsed.content` and emit a blank line between blocks, `<pre>`
verbatim, `- ` before list items, headings on their own line.

- Pros: fixes every downstream consumer; offsets stay 1:1 against
  `Article.content`, which keeps highlight anchoring trivial; no new rendering
  dependency.
- Cons: loses heading levels, bold, italic, links and code-block identity. For
  technical articles — the entire corpus of this project — a code block rendered
  as prose is a real loss.

### Alternative B: Store the cleaned HTML

- Pros: highest fidelity to the original.
- Cons: rendering it requires `dangerouslySetInnerHTML` plus a sanitiser, which
  turns stored user input into an XSS surface; offsets would point into HTML, so
  highlight anchoring would need a DOM walk and would break whenever the
  sanitiser changed its output.

### Alternative C: Markdown (chosen)

- Pros: keeps headings, lists, code blocks, links, emphasis, blockquotes, images
  and tables; one renderer serves both articles and Phase 5 notes, whose
  `Note.content` is already specified as Markdown; no raw-HTML execution path.
- Cons: highlight anchoring is harder than under Alternative A — see below.

### Why Markdown

The deciding factor was fidelity on technical articles. A reader that destroys
code blocks is not a reader anyone will re-read from, and re-reading is the point
of the feature. Sharing a renderer with notes was a second, smaller win.

## Consequences

**Easier:** the reader looks like the original article structurally; FTS,
`wordCount`, chunking and AI prompts all receive properly separated text; notes
in PR 2 reuse the same renderer.

**Harder:** highlight anchoring. Markdown rendering removes syntax characters, so
an offset in the rendered DOM is not an offset in the stored source. The planned
solution is mdast `position.start.offset`: `react-markdown` passes a `node` prop
to custom components, every mdast node carries a source position, and a `text`
node covers exactly its own characters — so a selection inside one text node maps
1:1. Escapes and HTML entities (`&amp;`, `\*`) are a known edge case. This is
recorded separately in the highlight-anchoring ADR.

**Accepted limitations:**

- Multi-column layouts, embedded iframes and videos, publisher CSS and image
  captions are lost. The reader links to the original instead.
- No syntax highlighting inside code blocks yet; `rehype-highlight` can be added
  later without touching stored data.
- `turndown-plugin-gfm` ships no type declarations, so
  `apps/api/src/types/turndown-plugin-gfm.d.ts` declares the four plugins it
  exports.
- Existing rows needed a backfill. `scripts/backfill-article-markdown.ts`
  re-fetches each URL, because the original HTML was never stored. It leaves
  `Concept`, `Question` and `Review` rows alone: regenerating them would delete
  `Question` rows, and `Review` cascades from those, destroying SM-2 progress.
  It refuses to overwrite when a re-fetched page still has no blank line, so a
  truncated fetch cannot replace bad content with worse.
- The backfill failed against Medium on the development machine: the local
  resolver returned `::1`/`127.0.0.1` for `medium.com`, so `fetch` got
  `ECONNREFUSED`. Chrome reached the site over DNS-over-HTTPS, which is also how
  those articles were saved in the first place. The three rows were deleted and
  re-saved through the extension instead. The same blocking breaks
  `fetchAndExtract`, the server-side fallback used when `quick-save` arrives
  without HTML.

## References

- PRD Section 7.1 Stage 1–2, Section 12 (Phase 5)
- ADR-0005 (browser extension architecture) — the path that produced the data
- ADR-0012 (orphan concept cleanup) — written in the same branch
- `apps/api/src/common/content/html-to-markdown.ts`
- `apps/api/src/common/content/chunk-content.ts`
- `apps/api/src/modules/extension/extension.service.ts`
- `apps/api/scripts/backfill-article-markdown.ts`
- `apps/web/src/components/markdown/MarkdownContent.tsx`
