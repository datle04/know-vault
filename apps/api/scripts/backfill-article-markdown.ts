import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import { createHash } from 'node:crypto';
import {
  htmlToMarkdown,
  countWords,
  hasBlockStructure,
} from '../src/common/content/html-to-markdown.js';
import { chunkContent } from '../src/common/content/chunk-content.js';
import { GeminiEmbeddingProvider } from '../src/modules/ai/providers/gemini-embedding.provider.js';

/**
 * One-off backfill: re-extract articles whose stored content lost its block
 * structure, then rebuild their chunks and embeddings.
 *
 * Articles saved before the Markdown extraction fix hold Readability's
 * `textContent`, which glues words together across block boundaries. That breaks
 * full-text search tokens and the word count, and it breaks chunking hardest:
 * chunkContent() splits on /\n{2,}/, so a structureless article became one chunk
 * with one embedding no matter how long it was.
 *
 * Concepts and Questions are left untouched on purpose. Regenerating them would
 * mean deleting Question rows, and Review rows cascade from those — which would
 * destroy the SM-2 progress built up in Phase 4.
 *
 * The original HTML was never stored, so each URL is re-fetched. Sites that need
 * a session (Medium member stories, paywalls) may return a shortened page or
 * refuse outright; those articles are reported and left exactly as they were.
 *
 * Run: pnpm --filter @knowvault/api backfill:article-markdown [--dry-run]
 */
async function main() {
  const dryRun = process.argv.includes('--dry-run');

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey && !dryRun) throw new Error('GEMINI_API_KEY is not set');

  const prisma = new PrismaClient();

  const articles = await prisma.article.findMany({
    select: { id: true, url: true, title: true, content: true },
    orderBy: { savedAt: 'asc' },
  });
  const broken = articles.filter(
    (article) => !hasBlockStructure(article.content),
  );

  console.log(
    `${broken.length} of ${articles.length} articles have no block structure.`,
  );

  if (dryRun) {
    for (const article of broken)
      console.log(`  ${article.id}  ${article.url}`);
    await prisma.$disconnect();
    return;
  }

  const embedder = new GeminiEmbeddingProvider(apiKey!);
  const failed: { id: string; url: string; reason: string }[] = [];

  for (const article of broken) {
    try {
      const markdown = await refetchAsMarkdown(article.url, article.title);

      // A re-fetch that still has no blank line means the page was not served to
      // us in full. Overwriting would replace bad content with worse.
      if (!hasBlockStructure(markdown)) {
        failed.push({
          id: article.id,
          url: article.url,
          reason: 'refetched page still has no block structure',
        });
        continue;
      }

      const wordCount = countWords(markdown);

      await prisma.article.update({
        where: { id: article.id },
        data: {
          content: markdown,
          contentHash: createHash('sha256').update(markdown).digest('hex'),
          wordCount,
          readingTimeMin: Math.max(1, Math.round(wordCount / 200)),
        },
      });

      await prisma.articleChunk.deleteMany({
        where: { articleId: article.id },
      });

      const chunks = chunkContent(markdown);
      await prisma.articleChunk.createMany({
        data: chunks.map((content, order) => ({
          articleId: article.id,
          order,
          content,
          tokenCount: content.split(/\s+/).length,
        })),
      });

      const created = await prisma.articleChunk.findMany({
        where: { articleId: article.id },
        orderBy: { order: 'asc' },
        select: { id: true, content: true },
      });

      for (const chunk of created) {
        const { embedding } = await embedder.generateEmbedding(chunk.content);
        await prisma.$executeRaw`
          UPDATE "ArticleChunk"
          SET embedding = ${`[${embedding.join(',')}]`}::vector
          WHERE id = ${chunk.id}
        `;
      }

      console.log(
        `  ok    ${article.id}  ${chunks.length} chunks  ${wordCount} words`,
      );
    } catch (err) {
      failed.push({
        id: article.id,
        url: article.url,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  console.log(
    `\nRepaired ${broken.length - failed.length} of ${broken.length}.`,
  );
  for (const f of failed) {
    console.log(`  FAILED ${f.id}  ${f.url}\n         ${f.reason}`);
  }

  await prisma.$disconnect();
}

async function refetchAsMarkdown(
  url: string,
  fallbackTitle: string,
): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'KnowVault/1.0 (article reader)' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`fetch returned ${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const dom = new JSDOM(html, { url });
  const parsed = new Readability(dom.window.document).parse();

  if (!parsed?.content) {
    throw new Error(`Readability extracted nothing for "${fallbackTitle}"`);
  }
  return htmlToMarkdown(parsed.content);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
