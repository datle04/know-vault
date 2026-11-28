import 'dotenv/config';
import { PrismaClient, type LinkSource } from '@prisma/client';

/**
 * One-off sweep: delete concepts that nothing references any more.
 *
 * Duplicates the predicate of PrismaConceptRepository.deleteOrphaned rather than
 * importing it, because that class needs Nest DI to construct and this script
 * runs under tsx without emitted decorator metadata — the same reason
 * backfill-concept-embeddings.ts is self-contained. The predicate is small and
 * the ADR records it; if it ever grows, lift it into a shared query module.
 *
 * Run: pnpm --filter @knowvault/api cleanup:orphan-concepts [--dry-run]
 */
const USER_INTENT_LINKS: LinkSource[] = ['USER_CREATED', 'USER_CONFIRMED'];

const ORPHANED = {
  articles: { none: {} },
  questions: { none: {} },
  noteLinks: { none: {} },
  outgoingLinks: { none: { source_type: { in: USER_INTENT_LINKS } } },
  incomingLinks: { none: { source_type: { in: USER_INTENT_LINKS } } },
} as const;

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = new PrismaClient();

  const orphans = await prisma.concept.findMany({
    where: ORPHANED,
    select: { id: true, userId: true, name: true },
    orderBy: { name: 'asc' },
  });

  console.log(`${orphans.length} orphaned concept(s) found.`);
  for (const concept of orphans) {
    console.log(`  ${concept.id}  ${concept.name}`);
  }

  if (dryRun || orphans.length === 0) {
    await prisma.$disconnect();
    return;
  }

  const { count } = await prisma.concept.deleteMany({ where: ORPHANED });
  console.log(`Deleted ${count}.`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
