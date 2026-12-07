import { createTestDb } from '@tarnblau/db/testing';
import { KeyRing, LocalCustodian } from '@tarnblau/security';
import { loadConfig } from './config.ts';
import { Vault } from './vault.ts';

/** In-memory database, key ring and vault for service tests. */
export async function createTestPlatform() {
  const database = await createTestDb();
  const keyRing = new KeyRing({
    keys: { test: Buffer.alloc(32, 1) },
    activeKeyId: 'test',
    indexKey: Buffer.alloc(32, 2),
  });
  const vault = new Vault(database.db, { custodian: new LocalCustodian(keyRing), index: keyRing.index });
  const config = loadConfig({ TB_ENV: 'test', TB_PUBLIC_ORIGIN: 'http://localhost:3000' });
  return { ...database, keyRing, vault, config };
}
