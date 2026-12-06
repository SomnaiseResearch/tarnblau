# 2. Postgres as the only shared dependency, with a SQL job queue

Date: 2026-12-06 · Status: accepted

## Decision

Use Postgres for domain data and for work distribution (`jobs` table, `FOR UPDATE SKIP LOCKED`, leases, `LISTEN/NOTIFY`).
Jobs are enqueued in the same transaction as the domain change that causes them, so no outbox is needed.

## Alternatives

NATS JetStream or Redis Streams would add a second stateful system and require an outbox for reliable publishing.
Postgres handles the expected volume (tens of thousands of messages per day) with room to spare.

## Consequences

Any service in any language can take part by implementing the claim, complete and fail statements. Job payloads carry
ids only, so the queue never holds personal data.
