import { CryptoError, type DataKey, KEY_BYTES, type KeyRing } from './envelope.ts';

/** Removes every trailing occurrence of a character, without a backtracking regular expression. */
function trimEnd(value: string, char: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === char) end--;
  return value.slice(0, end);
}

/**
 * Holder of the key encryption keys. Services ask it to create, unwrap and re-wrap data keys and never see a KEK
 * themselves when the custodian is the vault service.
 */
export interface KeyCustodian {
  /** Key id that wraps new data keys. */
  activeKeyId(): Promise<string>;
  /** Creates a data key for a subject and returns it with its wrapped form for storage. */
  createDataKey(subject: string): Promise<{ key: DataKey; wrapped: Buffer; keyId: string }>;
  /** Unwraps a stored data key. The subject must match the one the key was created for. */
  unwrap(subject: string, wrapped: Uint8Array): Promise<DataKey>;
  /** Re-wraps a data key with the active KEK. Returns null when it already uses the active one. */
  rewrap(subject: string, wrapped: Uint8Array): Promise<{ wrapped: Buffer; keyId: string } | null>;
}

/** Custodian for development, tests and single-process deployments: the KEKs live in this process. */
export class LocalCustodian implements KeyCustodian {
  readonly #ring: KeyRing;

  constructor(ring: KeyRing) {
    this.#ring = ring;
  }

  async activeKeyId(): Promise<string> {
    return this.#ring.activeKeyId;
  }

  async createDataKey(subject: string): Promise<{ key: DataKey; wrapped: Buffer; keyId: string }> {
    const { key, wrapped } = this.#ring.createDataKey(subject);
    return { key, wrapped, keyId: this.#ring.activeKeyId };
  }

  async unwrap(subject: string, wrapped: Uint8Array): Promise<DataKey> {
    return this.#ring.unwrap(subject, wrapped);
  }

  async rewrap(subject: string, wrapped: Uint8Array): Promise<{ wrapped: Buffer; keyId: string } | null> {
    const rewrapped = this.#ring.rewrap(subject, wrapped);
    return rewrapped ? { wrapped: rewrapped, keyId: this.#ring.activeKeyId } : null;
  }
}

export interface RemoteCustodianOptions {
  /** Base URL of the vault service, for example http://vault:4010. */
  url: string;
  /** Shared bearer token (FM_VAULT_TOKEN). */
  token: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

const STATUS_TTL_MS = 60_000;

/**
 * Client of the vault service in services/vault. The KEKs never leave the vault: this process only receives the
 * data keys it asks for, so a compromised service cannot take the master keys with it.
 */
export class RemoteCustodian implements KeyCustodian {
  readonly #url: string;
  readonly #token: string;
  readonly #timeoutMs: number;
  readonly #fetch: typeof fetch;
  #status: { activeKeyId: string; expires: number } | null = null;

  constructor(options: RemoteCustodianOptions) {
    this.#url = trimEnd(options.url, '/');
    this.#token = options.token;
    this.#timeoutMs = options.timeoutMs ?? 5_000;
    this.#fetch = options.fetch ?? fetch;
  }

  async activeKeyId(): Promise<string> {
    if (this.#status && this.#status.expires > Date.now()) return this.#status.activeKeyId;
    const status = await this.#call<{ activeKeyId: string }>('GET', '/v1/status');
    this.#status = { activeKeyId: status.activeKeyId, expires: Date.now() + STATUS_TTL_MS };
    return status.activeKeyId;
  }

  async createDataKey(subject: string): Promise<{ key: DataKey; wrapped: Buffer; keyId: string }> {
    const result = await this.#call<{ key: string; wrapped: string; keyId: string }>('POST', '/v1/data-keys', {
      subject,
    });
    return { key: { subject, bytes: dataKeyBytes(result.key) }, wrapped: decode(result.wrapped), keyId: result.keyId };
  }

  async unwrap(subject: string, wrapped: Uint8Array): Promise<DataKey> {
    const result = await this.#call<{ key: string }>('POST', '/v1/data-keys/unwrap', {
      subject,
      wrapped: Buffer.from(wrapped).toString('base64url'),
    });
    return { subject, bytes: dataKeyBytes(result.key) };
  }

  async rewrap(subject: string, wrapped: Uint8Array): Promise<{ wrapped: Buffer; keyId: string } | null> {
    const result = await this.#call<{ wrapped: string | null; keyId: string }>('POST', '/v1/data-keys/rewrap', {
      subject,
      wrapped: Buffer.from(wrapped).toString('base64url'),
    });
    return result.wrapped ? { wrapped: decode(result.wrapped), keyId: result.keyId } : null;
  }

  async #call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await this.#fetch(`${this.#url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.#token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.#timeoutMs),
    });
    if (response.status === 422) throw new CryptoError('the vault could not unwrap the data key');
    if (!response.ok) throw new Error(`vault ${method} ${path} failed with status ${response.status}`);
    return (await response.json()) as T;
  }
}

function decode(value: string): Buffer {
  return Buffer.from(value, 'base64url');
}

function dataKeyBytes(value: string): Buffer {
  const bytes = decode(value);
  if (bytes.byteLength !== KEY_BYTES) throw new CryptoError('the vault returned a data key of the wrong length');
  return bytes;
}
