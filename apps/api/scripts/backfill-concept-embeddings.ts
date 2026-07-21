import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { GeminiEmbeddingProvider } from '../src/modules/ai/providers/gemini-embedding.provider.js';

/**
 * One-off backfill: embed every concept with a NULL embedding.
 *
 * Self-contained (no Nest DI) so it can run under tsx without relying on
 * emitted decorator metadata. The runtime path (ConceptEmbeddingService) still
 * owns going-forward embedding; this just catches up existing rows.
 * Run: pnpm --filter @knowvault/api backfill:concept-embeddings
 */
async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');

  const prisma = new PrismaClient();
  const embedder = new GeminiEmbeddingProvider(apiKey);

  const pending = await prisma.$queryRaw<
    { id: string; name: string; description: string | null }[]
  >`SELECT id, name, description FROM "Concept" WHERE embedding IS NULL`;

  console.log(`Embedding ${pending.length} concepts...`);
  let done = 0;
  for (const c of pending) {
    const text = c.description ? `${c.name}. ${c.description}` : c.name;
    const { embedding } = await embedder.generateEmbedding(text);
    await prisma.$executeRaw`
      UPDATE "Concept"
      SET embedding = ${`[${embedding.join(',')}]`}::vector
      WHERE id = ${c.id}
    `;
    done += 1;
    if (done % 10 === 0) console.log(`  ${done}/${pending.length}`);
  }

  console.log(`Done: ${done} concepts embedded.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
