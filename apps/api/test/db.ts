import { PrismaClient } from '@prisma/client';
import { inject } from 'vitest';

/** A client bound to the container started in globalSetup. */
export function createTestPrisma(): PrismaClient {
  return new PrismaClient({
    datasources: { db: { url: inject('databaseUrl') } },
  });
}

/**
 * Wipes every table between tests. CASCADE handles the FK order, so this does
 * not need updating when a table is added.
 */
export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  if (tables.length === 0) return;

  const list = tables.map((t) => `"public"."${t.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} CASCADE`);
}
