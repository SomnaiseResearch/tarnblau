<p align="center">
  <img src="docs/assets/mark.svg" width="88" height="88" alt="Vergissmich mark">
</p>

<h1 align="center">Vergissmich</h1>

<p align="center">
  <strong>Removes your personal data from data brokers. Automatically, repeatedly, in the open.</strong>
</p>

<p align="center">
  Enter your details once and sign one authorisation. Vergissmich sends GDPR erasure requests to every relevant data
  broker, answers their questions, follows up after the deadline and repeats everything every few months.
</p>

<p align="center">
  <a href="#quick-start">Self-host</a>
  &nbsp;·&nbsp;
  <a href="docs/architecture.md">Architecture</a>
  &nbsp;·&nbsp;
  <a href="SECURITY.md">Security</a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
  &nbsp;·&nbsp;
  <a href="https://github.com/SomnaiseResearch/forget-me/discussions">Discuss</a>
</p>

<p align="center">
  <a href="https://github.com/SomnaiseResearch/forget-me/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/forget-me/ci.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="https://github.com/SomnaiseResearch/forget-me/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/forget-me/codeql.yml?branch=main&label=CodeQL&style=flat-square"></a>
  <a href="https://github.com/SomnaiseResearch/forget-me/actions/workflows/security.yml"><img alt="Security scan" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/forget-me/security.yml?branch=main&label=security&style=flat-square"></a>
  <a href="LICENSE"><img alt="Apache-2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-2f5fdb?style=flat-square"></a>
</p>

<p align="center">
  <img src="docs/assets/landing.png" width="860" alt="The Vergissmich website with the pixel night scene">
</p>

> [!WARNING]
> Vergissmich is pre-1.0. The broker catalog is being re-verified, and an operator must review the legal texts before
> accepting real users. Never point a development setup at real brokers: the default configuration sends all mail to
> a local Mailpit inbox.

## What it does

| | |
| --- | --- |
| **One-time setup** | Name, addresses, e-mail addresses (each confirmed by code), phone numbers and optional details. One authorisation, signed by typing your name. |
| **Automatic requests** | An erasure request (Art. 17 GDPR) and an objection to direct marketing (Art. 21) for every broker that concerns your country, in the broker's language, with only the details that broker needs. |
| **Replies handled** | Replies are matched through per-letter reply addresses and sorted: deleted, no data, blocked, identity check, form required, refused. Identity requests get an automatic answer based on Art. 12(6) GDPR; anything unclear goes to an operator, not to you. |
| **Deadlines and repeats** | A reminder after the one-month deadline, a record when brokers stay silent, and a new round every 2, 3 or 6 months, including brokers added to the catalog later. |
| **Your data protected** | A data key per person, wrapped by rotating master keys that only a separate Rust vault holds; deleting the account shreds the key. Blind indexes, scrypt, TOTP, rate limits, an audit log, no tracking. |
| **Open catalog** | One JSON file per broker with the privacy contact, the details it needs and sources with quotes, validated in CI. |
| **Two languages** | Website, app and e-mails in English and German; letters in English, German, French, Spanish, Italian, Dutch and Polish, plus UK GDPR, Swiss FADP and CCPA variants. |

<p align="center">
  <img src="docs/assets/dashboard.png" width="860" alt="The dashboard with progress, counts and activity">
</p>

## How it works

```mermaid
flowchart LR
  user([Person]) -->|enters details once,<br/>signs authorisation| api[API]
  api --> pg[(Postgres<br/>encrypted data + job queue)]
  engine[Engine] -->|plans cases,<br/>writes letters| pg
  dispatcher[Dispatcher] -->|SMTP or Resend| brokers([Data brokers])
  brokers -->|replies to r-token@inbound| inbound[Inbound]
  inbound -->|matches and stores| pg
  engine -->|classifies replies,<br/>reminders, repeat rounds| pg
  pg --> dispatcher
```

Every service talks only through Postgres: encrypted domain tables and a `jobs` table claimed with
`FOR UPDATE SKIP LOCKED`. Any number of engine, dispatcher and inbound replicas can run side by side, and each service
can be replaced by an implementation in another language. Details in [docs/architecture.md](docs/architecture.md).

## Quick start

Requirements: Node.js 24, npm and Docker.

```console
git clone https://github.com/SomnaiseResearch/forget-me.git
cd forget-me
npm ci
cp .env.example .env && npm run --silent keys >> .env
npm run dev:infra   # Postgres and Mailpit
npm run dev         # API, engine, dispatcher, inbound service and web app
```

Open <http://localhost:3000>, create an account and read every outgoing e-mail in Mailpit at <http://localhost:8025>.
For a production deployment see [docs/self-hosting.md](docs/self-hosting.md).

## Repository

| Path | |
| --- | --- |
| [`apps/web`](apps/web) | Next.js website and app: landing page, broker directory, guides, dashboard |
| [`apps/api`](apps/api) | Hono HTTP API: accounts, onboarding, dashboard, export, deletion, operator console |
| [`apps/engine`](apps/engine) | Planning, letters, reply classification, deadlines, repeat rounds, retention |
| [`apps/dispatcher`](apps/dispatcher) | Delivery through SMTP or Resend with idempotency and pacing |
| [`apps/inbound`](apps/inbound) | Broker replies through signed webhooks or IMAP |
| [`services/vault`](services/vault) | Rust key custody service: the only holder of the master keys in production |
| [`services/catalog-monitor`](services/catalog-monitor) | Go service that checks broker mail domains and pages daily and pauses dead routes |
| [`packages/catalog`](packages/catalog) | The broker catalog and its schema |
| [`packages/core`](packages/core) | Domain logic: planning, letters, classifier, case transitions |
| [`packages/security`](packages/security) | Envelope encryption, blind indexes, passwords, TOTP |
| [`packages/db`](packages/db) | Schema, SQL migrations, job queue |

## Documentation

- [Architecture](docs/architecture.md)
- [Encryption and key management](docs/security/encryption.md)
- [Self-hosting](docs/self-hosting.md)
- [GDPR documentation for operators](docs/privacy/README.md)
- [Broker catalog](packages/catalog/README.md)
- [Roadmap](ROADMAP.md) and [changelog](CHANGELOG.md)

## Contributing

Bug reports, translations, catalog entries and code are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md): claim an
issue with `/claim`, sign off your commits (`git commit -s`) and accept the [CLA](CLA.md) on your pull request.

## License

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The Vergissmich name, mark and pixel illustrations are
covered by the [trademark policy](TRADEMARKS.md). Stewarded by [Somnaise Research](https://github.com/SomnaiseResearch).
