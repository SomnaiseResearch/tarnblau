import { type Db, dataKeys } from '@forget-me/db';
import type { BlindIndex, DataKey, KeyCustodian, ServiceKeys } from '@forget-me/security';
import { eq, ne } from 'drizzle-orm';

/**
 * Access to per-subject data keys stored in the keystore schema. Wrapping and unwrapping happen at the key
 * custodian: in this process for development, in the vault service in production. Unwrapped keys are cached briefly
 * in memory to avoid an unwrap per field; the cache is bounded and short-lived so that a shredded key stops working
 * quickly in every replica.
 */
export class Vault {
  readonly #custodian: KeyCustodian;
  readonly #index: BlindIndex;
  readonly #db: Db;
  readonly #cache = new Map<string, { key: DataKey; expires: number }>();
  readonly #ttlMs: number;
  readonly #maxEntries: number;

  constructor(db: Db, keys: ServiceKeys, options: { ttlMs?: number; maxEntries?: number } = {}) {
    this.#db = db;
    this.#custodian = keys.custodian;
    this.#index = keys.index;
    this.#ttlMs = options.ttlMs ?? 60_000;
    this.#maxEntries = options.maxEntries ?? 2_000;
  }

  /** Creates and stores a new data key for a subject (a user id, or "system"). */
  async create(subject: string, db: Db = this.#db): Promise<DataKey> {
    const { key, wrapped, keyId } = await this.#custodian.createDataKey(subject);
    await db.insert(dataKeys).values({ subject, wrapped, keyId });
    this.#remember(key);
    return key;
  }

  /** Returns the data key of a subject. Throws when it was shredded or never existed. */
  async get(subject: string, db: Db = this.#db): Promise<DataKey> {
    const cached = this.#cache.get(subject);
    if (cached && cached.expires > Date.now()) return cached.key;
    const [row] = await db.select().from(dataKeys).where(eq(dataKeys.subject, subject));
    if (!row) throw new Error('data key not found');
    const key = await this.#custodian.unwrap(subject, row.wrapped);
    this.#remember(key);
    return key;
  }

  /** Returns the key of a subject, creating it on first use (used for the system key). */
  async ensure(subject: string): Promise<DataKey> {
    try {
      return await this.get(subject);
    } catch {
      const { wrapped, keyId } = await this.#custodian.createDataKey(subject);
      await this.#db.insert(dataKeys).values({ subject, wrapped, keyId }).onConflictDoNothing();
      return this.get(subject);
    }
  }

  /** Deletes a subject's key. All ciphertext of that subject, in the database and in backups, becomes unreadable. */
  async shred(subject: string, db: Db = this.#db): Promise<void> {
    await db.delete(dataKeys).where(eq(dataKeys.subject, subject));
    this.#cache.delete(subject);
  }

  /** Re-wraps keys that still use an older key encryption key. Returns how many were updated. */
  async rotate(batchSize = 500): Promise<number> {
    const activeKeyId = await this.#custodian.activeKeyId();
    const rows = await this.#db.select().from(dataKeys).where(ne(dataKeys.keyId, activeKeyId)).limit(batchSize);
    for (const row of rows) {
      const rewrapped = await this.#custodian.rewrap(row.subject, row.wrapped);
      if (!rewrapped) continue;
      await this.#db
        .update(dataKeys)
        .set({ wrapped: rewrapped.wrapped, keyId: rewrapped.keyId, rotatedAt: new Date() })
        .where(eq(dataKeys.subject, row.subject));
    }
    return rows.length;
  }

  /** Keyed blind index for equality lookups. */
  index(purpose: string, normalizedValue: string): Buffer {
    return this.#index.compute(purpose, normalizedValue);
  }

  #remember(key: DataKey): void {
    if (this.#cache.size >= this.#maxEntries) {
      const oldest = this.#cache.keys().next().value;
      if (oldest !== undefined) this.#cache.delete(oldest);
    }
    this.#cache.set(key.subject, { key, expires: Date.now() + this.#ttlMs });
  }
}

export const SYSTEM_SUBJECT = 'system';
