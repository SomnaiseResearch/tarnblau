import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CryptoError,
  decryptField,
  encryptField,
  KeyRing,
  LocalCustodian,
  RemoteCustodian,
  serviceKeysFromEnv,
} from '../src/index.ts';

const key = (fill: number) => Buffer.alloc(32, fill);
const ring = (activeKeyId = 'k1') => new KeyRing({ keys: { k0: key(4), k1: key(5) }, activeKeyId, indexKey: key(6) });
const TOKEN = 'a-test-token-that-is-longer-than-32-characters';

/** A stand-in for services/vault that speaks its HTTP protocol on top of a local key ring. */
function fakeVault(keys: KeyRing): typeof fetch {
  const local = new LocalCustodian(keys);
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (headers.get('authorization') !== `Bearer ${TOKEN}`)
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    const path = new URL(String(input)).pathname;
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const wrapped = body.wrapped ? Buffer.from(body.wrapped, 'base64url') : Buffer.alloc(0);
    try {
      if (path === '/v1/status') return Response.json({ activeKeyId: keys.activeKeyId, keyIds: keys.keyIds });
      if (path === '/v1/data-keys') {
        const created = await local.createDataKey(body.subject);
        return Response.json({
          key: Buffer.from(created.key.bytes).toString('base64url'),
          wrapped: created.wrapped.toString('base64url'),
          keyId: created.keyId,
        });
      }
      if (path === '/v1/data-keys/unwrap') {
        const unwrapped = await local.unwrap(body.subject, wrapped);
        return Response.json({ key: Buffer.from(unwrapped.bytes).toString('base64url') });
      }
      if (path === '/v1/data-keys/rewrap') {
        const rewrapped = await local.rewrap(body.subject, wrapped);
        return Response.json({ wrapped: rewrapped?.wrapped.toString('base64url') ?? null, keyId: keys.activeKeyId });
      }
    } catch {
      return Response.json({ error: 'unwrap-failed' }, { status: 422 });
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}

describe('RemoteCustodian', () => {
  it('creates, unwraps and rewraps data keys through the vault protocol', async () => {
    const before = new RemoteCustodian({ url: 'http://vault:4010/', token: TOKEN, fetch: fakeVault(ring('k0')) });
    const created = await before.createDataKey('user-1');
    expect(created.keyId).toBe('k0');
    const sealed = encryptField(created.key, 'profiles.data', 'Erika Mustermann');

    const after = new RemoteCustodian({ url: 'http://vault:4010', token: TOKEN, fetch: fakeVault(ring('k1')) });
    expect(await after.activeKeyId()).toBe('k1');
    const unwrapped = await after.unwrap('user-1', created.wrapped);
    expect(decryptField(unwrapped, 'profiles.data', sealed)).toBe('Erika Mustermann');
    const rewrapped = await after.rewrap('user-1', created.wrapped);
    expect(rewrapped?.keyId).toBe('k1');
    expect(await after.rewrap('user-1', rewrapped!.wrapped)).toBeNull();
  });

  it('turns a refused unwrap into a CryptoError and other failures into errors', async () => {
    const vault = new RemoteCustodian({ url: 'http://vault:4010', token: TOKEN, fetch: fakeVault(ring()) });
    const { wrapped } = await vault.createDataKey('user-1');
    await expect(vault.unwrap('user-2', wrapped)).rejects.toBeInstanceOf(CryptoError);
    const intruder = new RemoteCustodian({ url: 'http://vault:4010', token: 'wrong', fetch: fakeVault(ring()) });
    await expect(intruder.activeKeyId()).rejects.toThrow('status 401');
  });

  it('unwraps data keys wrapped by the Rust vault', () => {
    const file = new URL('../../../services/vault/testdata/rust-vectors.json', import.meta.url);
    const vectors = JSON.parse(readFileSync(file, 'utf8')) as {
      keys: Record<string, string>;
      activeKeyId: string;
      cases: { subject: string; key: string; wrapped: string }[];
    };
    const keys = Object.fromEntries(
      Object.entries(vectors.keys).map(([id, value]) => [id, Buffer.from(value, 'base64url')]),
    );
    const rustRing = new KeyRing({ keys, activeKeyId: vectors.activeKeyId, indexKey: key(1) });
    expect(vectors.cases.length).toBeGreaterThan(0);
    for (const vector of vectors.cases) {
      const unwrapped = rustRing.unwrap(vector.subject, Buffer.from(vector.wrapped, 'base64url'));
      expect(Buffer.from(unwrapped.bytes).toString('base64url')).toBe(vector.key);
    }
  });
});

describe('serviceKeysFromEnv', () => {
  const index = key(6).toString('base64url');
  const masterKeys = JSON.stringify({ k1: key(5).toString('base64url') });

  it('keeps the key encryption keys local without a vault', async () => {
    const keys = serviceKeysFromEnv({ TB_MASTER_KEYS: masterKeys, TB_MASTER_KEY_ID: 'k1', TB_INDEX_KEY: index });
    expect(keys.custodian).toBeInstanceOf(LocalCustodian);
    expect(await keys.custodian.activeKeyId()).toBe('k1');
    expect(keys.index.compute('user-email', 'a@example.org')).toEqual(ring().blindIndex('user-email', 'a@example.org'));
  });

  it('uses the vault and refuses local master keys when TB_VAULT_URL is set', () => {
    const remote = { TB_VAULT_URL: 'http://vault:4010', TB_VAULT_TOKEN: TOKEN, TB_INDEX_KEY: index };
    expect(serviceKeysFromEnv(remote).custodian).toBeInstanceOf(RemoteCustodian);
    expect(() => serviceKeysFromEnv({ ...remote, TB_MASTER_KEYS: masterKeys })).toThrow('only the vault holds them');
    expect(() => serviceKeysFromEnv({ ...remote, TB_VAULT_TOKEN: 'short' })).toThrow('at least 32 characters');
    expect(() => serviceKeysFromEnv({ TB_VAULT_URL: 'http://vault:4010', TB_VAULT_TOKEN: TOKEN })).toThrow(
      'TB_INDEX_KEY',
    );
  });
});
