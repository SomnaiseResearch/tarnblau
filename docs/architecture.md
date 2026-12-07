# Architecture

Vergissmich is a set of small services around one Postgres database. The web app and the API serve people; the engine,
the dispatcher and the inbound service do the work in the background; the vault holds the master keys; the catalog
monitor keeps an eye on the brokers.

```mermaid
flowchart TB
  subgraph edge[Edge]
    caddy[Caddy: TLS, routing]
  end
  subgraph app[Services]
    web[web: Next.js]
    api[api: Hono]
    engine[engine: planning, letters, replies, deadlines]
    dispatcher[dispatcher: SMTP or Resend]
    inbound[inbound: webhooks or IMAP]
  end
  pg[(Postgres: public schema + keystore schema)]
  vault[vault: Rust, key encryption keys]
  monitor[catalog-monitor: Go, DNS and page checks]
  mail[(Mail provider)]
  caddy --> web
  caddy -->|/api| api
  caddy -->|/inbound| inbound
  api --> pg
  engine --> pg
  dispatcher --> pg
  inbound --> pg
  dispatcher --> mail
  mail --> inbound
  api & engine & dispatcher & inbound -.->|wrap, unwrap| vault
  monitor --> pg
```

## Services

| Service | Responsibility | Scales by |
| --- | --- | --- |
| `web` | Website (static pages for every broker, country, category and guide) and the app UI. Calls the API on the same origin. | replicas behind Caddy |
| `api` | Accounts, sessions, onboarding, dashboard read models, export, deletion, operator console. Writes jobs for the engine. | replicas behind Caddy |
| `engine` | `plan.user`, `request.compose`, `request.followup`, `message.event`, `reply.classify`, `request.deadline`, `case.round`, `operator.action`, `engine.tick` | replicas |
| `dispatcher` | `message.send`: decrypts a stored message, attaches the authorisation PDF and hands it to the transport | replicas |
| `inbound` | Signed relay and Resend webhooks, optional IMAP polling; matches replies to requests and queues `reply.classify` | replicas behind Caddy |
| `catalog-monitor` (Go) | Once a day: checks that every privacy mail domain still has a mail server and that websites, opt-out forms and sources answer (robots.txt first). Pauses automated brokers whose mail domain is gone after repeated failures and lifts its own pauses when mail works again; results appear in the operator console. | one instance; replicas skip a run another one holds |
| `vault` (Rust) | Holds the key encryption keys; creates, unwraps and re-wraps data keys for the other services. No database access. See [encryption](security/encryption.md#the-vault-service). | replicas, as it keeps no state (the unwrap cap counts per replica) |
| `mail` (optional, docker-mailserver) | Compose profile `mail`: the MX for broker replies, which the inbound service reads over IMAPS and deletes once stored; optionally a DKIM-signing submission server that relays through the provider. Never delivers to recipient servers itself. See [self-hosting](self-hosting.md#your-own-mail-server-profile-mail) and [ADR 6](adr/0006-own-mail-server-for-receiving.md). | one instance; a second MX on another host for redundancy |

## The job queue

`jobs` rows carry a queue name, a JSON payload with ids only, a run time, attempts and a lease. Workers claim due rows
with `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)`, so replicas never take the same job. A crashed
worker's lease expires and another worker picks the job up. Failures back off exponentially (30 s to 6 h); provider
rate limits postpone a job without spending an attempt. `LISTEN`/`NOTIFY` wakes idle workers; polling is the fallback.
Because the protocol is plain SQL, a service can be rewritten in another language without touching the others.

## Lifecycle of a case

```mermaid
stateDiagram-v2
  [*] --> queued: plan.user
  queued --> sent: letter delivered to the provider
  sent --> awaitingReply: deadline scheduled (1 month, 45 days for CCPA)
  awaitingReply --> completed: deleted, no data, blocked, refused
  awaitingReply --> awaitingReply: acknowledged / identity request answered once
  awaitingReply --> actionNeeded: unclear reply, form required, identity insisted, bounce
  awaitingReply --> completed: no answer 14 days after the reminder (unresponsive)
  actionNeeded --> awaitingReply: operator filed the form
  actionNeeded --> completed: operator resolved
  completed --> queued: next round after 2, 3 or 6 months
```

The transitions are pure functions in `packages/core/src/cases.ts`; the engine persists a transition and its actions in
one transaction.

## Data model

Personal data is stored only as ciphertext (`*_enc` columns) or keyed blind indexes (`*_index`). Plain columns hold ids,
states and timestamps that scheduling needs. Wrapped data keys live in the separate `keystore` schema. See
[security/encryption.md](security/encryption.md).

## Catalog

The broker catalog is part of the code: one JSON file per broker, validated by Zod and bundled into
`packages/catalog/generated/catalog.json`, which both the services and the website import. Operators can pause a broker
at runtime (`broker_overrides`) without a release.

## Decisions

Architecture decision records live in [adr/](adr/).
