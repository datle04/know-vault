import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestPrisma, resetDatabase } from '../../../test/db.js';

describe('integration harness', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(() => resetDatabase(prisma));

  afterAll(() => prisma.$disconnect());

  it('runs the migrations', async () => {
    const user = await prisma.user.create({
      data: { email: 'harness@example.com', passwordHash: 'x' },
    });

    expect(user.id).toHaveLength(25);
  });

  // The whole point of the container: pgvector cannot be mocked.
  it('has pgvector with the right dimension', async () => {
    const [row] = await prisma.$queryRaw<{ distance: number }[]>`
      SELECT ${'[1,0,0]'}::vector <=> ${'[0,1,0]'}::vector AS distance
    `;

    expect(row?.distance).toBeCloseTo(1, 5);
  });

  it('truncates between tests', async () => {
    expect(await prisma.user.count()).toBe(0);
  });
});
