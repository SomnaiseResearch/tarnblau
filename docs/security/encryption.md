# Encryption and key management

## Keys

| Key | Where it lives | Purpose |
| --- | --- | --- |
| Key encryption keys (KEK), 32 bytes each, with ids | `TB_MASTER_KEYS` (JSON, or `TB_MASTER_KEYS_FILE`), active id in `TB_MASTER_KEY_ID`; only in the vault service when one is used | Wrap data keys |
| Index key, 32 bytes | `TB_INDEX_KEY` (or `TB_INDEX_KEY_FILE`), in the services | Derive blind-index keys |
| Data key (DEK), 32 bytes, one per person plus one `system` key | `keystore.data_keys`, wrapped | Encrypt that person's fields |
| Vault token | `TB_VAULT_TOKEN` (or `TB_VAULT_TOKEN_FILE`), in the vault and the services | Authenticate the services at the vault |

Generate a set with `npm run keys`. Keep the output in a secret manager or in Docker secrets, and back it up apart from
database backups. Losing every KEK makes all stored personal data unreadable.

## The vault service

[`services/vault`](../../services/vault) is a small Rust service and, in the Compose stack, the only process that
holds the KEKs. The API, engine, dispatcher and inbound service ask it to create, unwrap and re-wrap data keys over
HTTP on an internal network (`TB_VAULT_URL`, bearer token `TB_VAULT_TOKEN`). They refuse to start when they are given
both a vault URL and `TB_MASTER_KEYS`, and Compose blanks the master keys in their containers.

- The vault has no database access and never sees personal data, only data keys and their wrapped form.
- A compromised service can ask for data keys while it runs, but it cannot take the master keys with it: once it is
  removed, old database backups stay protected.
- Unwraps are capped per minute (`TB_VAULT_UNWRAPS_PER_MINUTE`, default 6000, 0 disables the cap), which slows down
  bulk extraction. Once a minute the vault logs counts of created, unwrapped, re-wrapped, failed, unauthorised and
  rate-limited requests; it never logs subjects or key material.
- Keys are wiped from the vault's memory after use. The service runs as a non-root user in a distroless image with a
  read-only file system.

| Method and path | Body | Answer |
| --- | --- | --- |
| `GET /healthz` | | `204`, no token needed |
| `GET /v1/status` | | `{"activeKeyId", "keyIds"}` |
| `POST /v1/data-keys` | `{"subject"}` | `{"key", "wrapped", "keyId"}` |
| `POST /v1/data-keys/unwrap` | `{"subject", "wrapped"}` | `{"key"}`, or `422` when the subject or key does not match |
| `POST /v1/data-keys/rewrap` | `{"subject", "wrapped"}` | `{"wrapped": null or bytes, "keyId"}` |

Binary values are unpadded base64url. Without `TB_VAULT_URL` the services keep the KEKs in their own process, which is
how `npm run dev` and the tests work. Both implementations share the byte format below and test it against each other
with committed vectors (`services/vault/testdata`).

## Formats

All formats start with a version byte (`0x01`) so that they can evolve. The `forget-me:` prefix of the associated
data and HKDF labels comes from the project's first name and stays: it is part of the format, and changing it would
make existing ciphertexts and blind indexes unreadable.

**Wrapped data key**

```text
0x01 | u8 len(kid) | kid (ASCII) | nonce (12) | ciphertext (32) | tag (16)
AES-256-GCM with KEK[kid], associated data = "forget-me:dek:v1:" + subject
```

**Encrypted field**

```text
0x01 | nonce (12) | ciphertext | tag (16)
AES-256-GCM with the subject's DEK, associated data = "forget-me:field:v1:" + subject + ":" + context
```

`context` names the storage location, for example `identifiers.value:<uuid>` or `messages.content:<uuid>`. A ciphertext
copied to another row or account fails to decrypt.

**Blind index**

```text
key(purpose) = HKDF-SHA256(ikm = index key, salt = empty, info = "forget-me:blind-index:v1:" + purpose, length 32)
index = HMAC-SHA256(key(purpose), normalised value)
```

Purposes in use: `user-email`, `identifier:<kind>`, `client`, `rate-email`. Indexes of different purposes cannot be
joined.

## Rotation

1. Add a new key to `TB_MASTER_KEYS` and point `TB_MASTER_KEY_ID` at it. Keep the old keys.
2. Restart the vault (or, without a vault, the services). New data keys are wrapped with the new key; old ones stay
   readable.
3. The engine re-wraps old data keys in batches every six hours (`Vault.rotate`).
4. When `select key_id, count(*) from keystore.data_keys group by 1` shows only the new id, remove the old key.

The index key does not rotate with the KEKs; changing it requires re-indexing.

## Crypto-shredding

Deleting an account deletes the user row (cascading to all personal tables) and the wrapped data key. Copies of the
person's ciphertext in database backups can no longer be decrypted once no backup of `keystore.data_keys` that still
contains the key remains. Back up the `keystore` schema separately and keep that backup's retention short.
