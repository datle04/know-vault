import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

/** `new URL(...).pathname` yields "/C:/..." on Windows, which is not a path. */
const apiRoot = fileURLToPath(new URL('..', import.meta.url));

let container: StartedPostgreSqlContainer;

/** One container for the whole run: booting Postgres per file costs ~5s each. */
export async function setup(project: TestProject) {
  container = await new PostgreSqlContainer('pgvector/pgvector:pg16').start();
  const url = container.getConnectionUri();

  // Prisma reads directUrl for DDL, so both have to point at the container.
  execSync('pnpm prisma migrate deploy', {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url },
    stdio: 'inherit',
  });

  project.provide('databaseUrl', url);
}

export async function teardown() {
  await container?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}
