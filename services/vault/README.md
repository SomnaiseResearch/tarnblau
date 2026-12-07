# Vergissmich vault

The vault is the only process that holds the key encryption keys (KEKs). The API, engine, dispatcher and inbound
service ask it to create, unwrap and re-wrap per-person data keys; they never see a KEK. The vault has no database
access and never sees personal data.

Protocol, threat model and byte formats: [docs/security/encryption.md](../../docs/security/encryption.md#the-vault-service).
Decision record: [ADR 4](../../docs/adr/0004-rust-vault-for-key-custody.md).

## Configuration

| Variable | Meaning |
| --- | --- |
| `FM_MASTER_KEYS` or `FM_MASTER_KEYS_FILE` | JSON object of key id to base64url key, as printed by `npm run keys` |
| `FM_MASTER_KEY_ID` | Key id that wraps new data keys |
| `FM_VAULT_TOKEN` or `FM_VAULT_TOKEN_FILE` | Shared bearer token of the services, at least 32 characters |
| `FM_VAULT_BIND` | Listen address, default `127.0.0.1:4010` (`0.0.0.0:4010` in the image) |
| `FM_VAULT_UNWRAPS_PER_MINUTE` | Cap on data key unwraps per minute, default 6000, 0 disables it |

## Development

```console
cargo test                                         # unit, HTTP and cross-language vector tests
cargo clippy --all-targets -- -D warnings
cargo run --example vectors > testdata/rust-vectors.json   # vectors for packages/security
node packages/security/scripts/vault-vectors.ts    # from the repository root: vectors for this crate
docker build -t forget-me/vault services/vault     # from the repository root; runs the tests as part of the build
```

The toolchain is pinned in `rust-toolchain.toml`. Test vectors use fixed, public test keys only.
