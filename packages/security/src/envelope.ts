import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

/**
 * Envelope encryption for personal data.
 *
 * Every data subject (and the system itself) owns a random 256-bit data encryption key (DEK). The DEK is stored
 * only in wrapped form: encrypted with a key encryption key (KEK) that never touches the database. Field values are
 * encrypted with the subject's DEK. Deleting the wrapped DEK makes every copy of that subject's ciphertext,
 * including copies in database backups, unreadable ("crypto-shredding").
 *
 * The byte formats are documented in docs/security/encryption.md and deliberately simple so that services written
 * in other languages (the Rust vault in services/vault) can read and write them.
 */

const FORMAT_VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
export const KEY_BYTES = 32;
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

// Domain separation labels. They keep the project's first name on purpose: they are part of the stored format, and
// changing them would make every existing ciphertext and blind index unreadable.
const DEK_CONTEXT = 'forget-me:dek:v1:';
const FIELD_CONTEXT = 'forget-me:field:v1:';
const INDEX_CONTEXT = 'forget-me:blind-index:v1:';

export class CryptoError extends Error {
  override name = 'CryptoError';
}

export interface KeyRingOptions {
  /** Key encryption keys by key id. Each key must be 32 bytes. */
  keys: Readonly<Record<string, Uint8Array>>;
  /** Key id used to wrap new DEKs. */
  activeKeyId: string;
  /** Long-lived secret for blind indexes. It does not rotate with the KEKs. */
  indexKey: Uint8Array;
}

/** A data encryption key in plaintext. Keep it in memory only as long as needed. */
export interface DataKey {
  readonly subject: string;
  readonly bytes: Uint8Array;
}

function assertKey(name: string, key: Uint8Array): void {
  if (key.byteLength !== KEY_BYTES) throw new CryptoError(`${name} must be ${KEY_BYTES} bytes`);
}

function seal(key: Uint8Array, plaintext: Uint8Array, aad: string): { nonce: Buffer; ciphertext: Buffer; tag: Buffer } {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return { nonce, ciphertext, tag: cipher.getAuthTag() };
}

function open(key: Uint8Array, nonce: Uint8Array, ciphertext: Uint8Array, tag: Uint8Array, aad: string): Buffer {
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new CryptoError('decryption failed');
  }
}

/**
 * Deterministic keyed hashes for equality lookups on encrypted values (login e-mail, rate limits, duplicate
 * detection). Each purpose gets its own key derived by HKDF, so indexes of different purposes cannot be joined. The
 * index secret does not rotate with the key encryption keys and stays with the services when a vault holds the KEKs.
 */
export class BlindIndex {
  readonly #root: Uint8Array;
  readonly #keys = new Map<string, Buffer>();

  constructor(indexKey: Uint8Array) {
    assertKey('index key', indexKey);
    this.#root = Uint8Array.from(indexKey);
  }

  compute(purpose: string, normalizedValue: string): Buffer {
    let key = this.#keys.get(purpose);
    if (!key) {
      key = Buffer.from(hkdfSync('sha256', this.#root, Buffer.alloc(0), INDEX_CONTEXT + purpose, KEY_BYTES));
      this.#keys.set(purpose, key);
    }
    return createHmac('sha256', key).update(normalizedValue, 'utf8').digest();
  }
}

/** Holds the key encryption keys and the blind index secret of one deployment. */
export class KeyRing {
  readonly activeKeyId: string;
  /** Blind indexes computed with this deployment's index secret. */
  readonly index: BlindIndex;
  readonly #keys: ReadonlyMap<string, Uint8Array>;

  constructor(options: KeyRingOptions) {
    const keys = new Map<string, Uint8Array>();
    for (const [id, key] of Object.entries(options.keys)) {
      if (!KEY_ID_PATTERN.test(id)) throw new CryptoError(`invalid key id "${id}"`);
      assertKey(`key ${id}`, key);
      keys.set(id, Uint8Array.from(key));
    }
    if (!keys.has(options.activeKeyId)) throw new CryptoError(`active key "${options.activeKeyId}" is not configured`);
    this.activeKeyId = options.activeKeyId;
    this.index = new BlindIndex(options.indexKey);
    this.#keys = keys;
  }

  /** Key ids that can unwrap DEKs, the active one included. */
  get keyIds(): string[] {
    return [...this.#keys.keys()];
  }

  /** Creates a fresh DEK for a subject and returns it together with its wrapped form for storage. */
  createDataKey(subject: string): { key: DataKey; wrapped: Buffer } {
    const key: DataKey = { subject, bytes: randomBytes(KEY_BYTES) };
    return { key, wrapped: this.wrap(key) };
  }

  /** Wraps a DEK with the active KEK. */
  wrap(key: DataKey): Buffer {
    assertKey('data key', key.bytes);
    const kek = this.#keys.get(this.activeKeyId)!;
    const kid = Buffer.from(this.activeKeyId, 'ascii');
    const { nonce, ciphertext, tag } = seal(kek, key.bytes, DEK_CONTEXT + key.subject);
    return Buffer.concat([Buffer.of(FORMAT_VERSION, kid.byteLength), kid, nonce, ciphertext, tag]);
  }

  /** Unwraps a stored DEK. The subject must match the one the key was created for. */
  unwrap(subject: string, wrapped: Uint8Array): DataKey {
    const data = Buffer.from(wrapped);
    if (data.byteLength < 2 || data[0] !== FORMAT_VERSION) throw new CryptoError('unsupported wrapped key format');
    const kidLength = data[1]!;
    const kidEnd = 2 + kidLength;
    const kid = data.subarray(2, kidEnd).toString('ascii');
    const kek = this.#keys.get(kid);
    if (!kek) throw new CryptoError(`key "${kid}" is not configured`);
    const expected = kidEnd + NONCE_BYTES + KEY_BYTES + TAG_BYTES;
    if (data.byteLength !== expected) throw new CryptoError('wrapped key has the wrong length');
    const nonce = data.subarray(kidEnd, kidEnd + NONCE_BYTES);
    const ciphertext = data.subarray(kidEnd + NONCE_BYTES, kidEnd + NONCE_BYTES + KEY_BYTES);
    const tag = data.subarray(expected - TAG_BYTES);
    return { subject, bytes: open(kek, nonce, ciphertext, tag, DEK_CONTEXT + subject) };
  }

  /** Key id that wrapped a stored DEK, used by the rotation job. */
  static wrappedKeyId(wrapped: Uint8Array): string {
    const data = Buffer.from(wrapped);
    if (data.byteLength < 2 || data[0] !== FORMAT_VERSION) throw new CryptoError('unsupported wrapped key format');
    return data.subarray(2, 2 + data[1]!).toString('ascii');
  }

  /** Re-wraps a DEK with the active KEK when it was wrapped with an older one. Returns null if nothing changes. */
  rewrap(subject: string, wrapped: Uint8Array): Buffer | null {
    if (KeyRing.wrappedKeyId(wrapped) === this.activeKeyId) return null;
    return this.wrap(this.unwrap(subject, wrapped));
  }

  /** Blind index with this deployment's index secret, see {@link BlindIndex}. */
  blindIndex(purpose: string, normalizedValue: string): Buffer {
    return this.index.compute(purpose, normalizedValue);
  }
}

/**
 * Encrypts a value with a subject's DEK. The context names where the value lives (for example
 * "identifiers.value:0193...") and is bound as associated data, so a ciphertext copied to another row fails to decrypt.
 */
export function encryptField(key: DataKey, context: string, plaintext: string | Uint8Array): Buffer {
  const bytes = typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext;
  const { nonce, ciphertext, tag } = seal(key.bytes, bytes, `${FIELD_CONTEXT}${key.subject}:${context}`);
  return Buffer.concat([Buffer.of(FORMAT_VERSION), nonce, ciphertext, tag]);
}

/** Decrypts a value written by {@link encryptField} and returns the raw bytes. */
export function decryptFieldBytes(key: DataKey, context: string, sealed: Uint8Array): Buffer {
  const data = Buffer.from(sealed);
  if (data.byteLength < 1 + NONCE_BYTES + TAG_BYTES || data[0] !== FORMAT_VERSION) {
    throw new CryptoError('unsupported ciphertext format');
  }
  const nonce = data.subarray(1, 1 + NONCE_BYTES);
  const ciphertext = data.subarray(1 + NONCE_BYTES, data.byteLength - TAG_BYTES);
  const tag = data.subarray(data.byteLength - TAG_BYTES);
  return open(key.bytes, nonce, ciphertext, tag, `${FIELD_CONTEXT}${key.subject}:${context}`);
}

/** Decrypts a UTF-8 string written by {@link encryptField}. */
export function decryptField(key: DataKey, context: string, sealed: Uint8Array): string {
  return decryptFieldBytes(key, context, sealed).toString('utf8');
}

/** Encrypts a JSON-serialisable value. */
export function encryptJson(key: DataKey, context: string, value: unknown): Buffer {
  return encryptField(key, context, JSON.stringify(value));
}

/** Decrypts a JSON value written by {@link encryptJson}. */
export function decryptJson<T>(key: DataKey, context: string, sealed: Uint8Array): T {
  return JSON.parse(decryptField(key, context, sealed)) as T;
}
