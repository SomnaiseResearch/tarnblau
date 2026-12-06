# 4. A Rust vault holds the key encryption keys

Date: 2026-12-06 · Status: accepted

## Context

Every server process loaded the key encryption keys (KEKs) from its environment. Remote code execution in any one of
the API, engine, dispatcher or inbound service would have exposed the master keys, and with them every database backup,
for as long as those backups exist.

## Decision

A separate service, `services/vault`, is the only holder of the KEKs in the Compose stack. It creates, unwraps and
re-wraps data keys over an authenticated HTTP API on an internal network, has no database access and never sees
personal data. The services keep the blind index secret and encrypt fields themselves with the data keys they
receive, so the hot path stays local and the byte formats from ADR 3 stay unchanged.

The vault is written in Rust: a small, memory-safe binary with audited RustCrypto primitives (AES-256-GCM), key
material that is wiped after use and a distroless runtime image. Without `FM_VAULT_URL` the services fall back to
in-process keys, which keeps development and tests simple.

## Consequences

The master keys can no longer leave the stack through a compromised service; such a service can only request data keys
while it runs, at a capped rate, and leaves a trace in the vault's activity log. The vault is a new dependency for every
request that needs a data key that is not cached; it is stateless and can run as several replicas. Both implementations
of the key format are tested against each other with committed vectors.
