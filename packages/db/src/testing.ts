import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { Db } from './client.ts';
import * as schema from './schema.ts';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** An in-memory Postgres (PGlite) with all migrations applied, for tests. */
export async function createTestDb(): Promise<{ db: Db; client: PGlite; close(): Promise<void> }> {
  const client = new PGlite();
  const database = drizzle(client, { schema });
  await migrate(database, { migrationsFolder });
  return { db: database as unknown as Db, client, close: () => client.close() };
}
