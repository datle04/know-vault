const TARGET_WORDS_PER_CHUNK = 600;

/**
 * Splits content into chunks of roughly TARGET_WORDS_PER_CHUNK words, never
 * cutting inside a block. Shared by the processing pipeline and the backfill
 * script so the two can never drift apart.
 */
export function chunkContent(content: string): string[] {
  const blocks = content.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  for (const block of blocks) {
    const combined = current ? `${current}\n\n${block}` : block;
    if (combined.split(/\s+/).length > TARGET_WORDS_PER_CHUNK && current) {
      chunks.push(current.trim());
      current = block;
    } else {
      current = combined;
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [content];
}
