import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { Database } from './client.ts';

export const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** Applies pending SQL migrations. Safe to run from several containers: Drizzle takes an advisory lock. */
export async function runMigrations(database: Database): Promise<void> {
  await migrate(database.db as Parameters<typeof migrate>[0], { migrationsFolder });
}
