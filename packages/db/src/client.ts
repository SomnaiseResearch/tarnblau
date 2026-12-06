import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import * as schema from './schema.ts';

/** Drizzle database or transaction, independent of the driver (node-postgres in services, PGlite in tests). */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  pool: pg.Pool;
  close(): Promise<void>;
}

/**
 * Opens a connection pool. `DATABASE_URL` follows the libpq format. Each service should connect with its own
 * database role so that grants can limit what it may read (see deploy/postgres/roles.sql).
 */
export function connect(
  url = process.env.DATABASE_URL,
  options: { max?: number; application?: string } = {},
): Database {
  if (!url) throw new Error('DATABASE_URL is not set');
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 10,
    application_name: options.application ?? 'forget-me',
    idleTimeoutMillis: 30_000,
  });
  const db = drizzle(pool, { schema }) as unknown as Db;
  return { db, pool, close: () => pool.end() };
}

/** Row array of a raw `db.execute()` result for both drivers. */
export function rowsOf<T>(result: unknown): T[] {
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}
