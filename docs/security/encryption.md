# Encryption and key management

## Keys

| Key | Where it lives | Purpose |
| --- | --- | --- |
| Key encryption keys (KEK), 32 bytes each, with ids | `FM_MASTER_KEYS` (JSON, or `FM_MASTER_KEYS_FILE`), active id in `FM_MASTER_KEY_ID` | Wrap data keys |
| Index key, 32 bytes | `FM_INDEX_KEY` (or `FM_INDEX_KEY_FILE`) | Derive blind-index keys |
| Data key (DEK), 32 bytes, one per person plus one `system` key | `keystore.data_keys`, wrapped | Encrypt that person's fields |

Generate a set with `npm run keys`. Keep the output in a secret manager or in Docker secrets, and back it up apart from
database backups. Losing every KEK makes all stored personal data unreadable.

## Formats

All formats start with a version byte (`0x01`) so that they can evolve.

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

1. Add a new key to `FM_MASTER_KEYS` and point `FM_MASTER_KEY_ID` at it. Keep the old keys.
2. Restart the services. New data keys are wrapped with the new key; old ones stay readable.
3. The engine re-wraps old data keys in batches every six hours (`Vault.rotate`).
4. When `select key_id, count(*) from keystore.data_keys group by 1` shows only the new id, remove the old key.

The index key does not rotate with the KEKs; changing it requires re-indexing.

## Crypto-shredding

Deleting an account deletes the user row (cascading to all personal tables) and the wrapped data key. Copies of the
person's ciphertext in database backups can no longer be decrypted once no backup of `keystore.data_keys` that still
contains the key remains. Back up the `keystore` schema separately and keep that backup's retention short.

## Planned: vault service

A Rust service will hold the KEKs and perform wrapping, unwrapping and field encryption over a narrow internal API,
so that no other service ever sees a KEK. The formats above are language-neutral for that reason.
