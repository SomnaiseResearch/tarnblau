# 3. Envelope encryption with per-person data keys

Date: 2026-12-06 · Status: accepted

## Decision

Encrypt every personal field with a per-person data key (AES-256-GCM, location bound as associated data). Wrap data
keys with rotating key encryption keys supplied outside the database. Store wrapped keys in a separate `keystore`
schema. Use HMAC blind indexes for equality lookups.

## Consequences

A database dump alone reveals no personal data. Deleting a person's wrapped key shreds their data, including copies in
backups once the keystore backup with that key has expired. Key rotation re-wraps small keys instead of re-encrypting
data. A later Rust vault can take over all key operations without changing formats.
