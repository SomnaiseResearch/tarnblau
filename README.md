<p align="center">
  <img src="docs/assets/mark.svg" width="88" height="88" alt="Tarnblau mark">
</p>

<h1 align="center">Tarnblau</h1>

<p align="center">
  <strong>Removes your personal data from data brokers. Automatically, repeatedly, in the open.</strong>
</p>

<p align="center">
  Enter your details once and sign one authorisation. Tarnblau sends GDPR erasure requests to every relevant data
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
  <a href="https://github.com/SomnaiseResearch/tarnblau/discussions">Discuss</a>
</p>

<p align="center">
  <a href="https://github.com/SomnaiseResearch/tarnblau/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/tarnblau/ci.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="https://github.com/SomnaiseResearch/tarnblau/actions/workflows/codeql.yml"><img alt="CodeQL" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/tarnblau/codeql.yml?branch=main&label=CodeQL&style=flat-square"></a>
  <a href="https://github.com/SomnaiseResearch/tarnblau/actions/workflows/security.yml"><img alt="Security scan" src="https://img.shields.io/github/actions/workflow/status/SomnaiseResearch/tarnblau/security.yml?branch=main&label=security&style=flat-square"></a>
  <a href="LICENSE"><img alt="Apache-2.0 license" src="https://img.shields.io/badge/license-Apache--2.0-2f5fdb?style=flat-square"></a>
</p>

<p align="center">
  <img src="docs/assets/tarnblau-overview.gif" width="720" alt="Fourteen-second preview: Tarnblau sends erasure requests to three data brokers, the listings dissolve into pixels and the progress reaches 100 percent">
</p>

> [!WARNING]
> Tarnblau is pre-1.0. The broker catalog is being re-verified, and an operator must review the legal texts before
> accepting real users. Never point a development setup at real brokers: the default configuration sends all mail to
> a local Mailpit inbox.

## What it does

| | |
| --- | --- |
| **One-time setup** | Name, addresses, e-mail addresses (each confirmed by code), phone numbers and optional details. One confirmation and authorisation, signed with your own signature drawn on screen (or by typing your name, if drawing is not possible). |
| **Automatic requests** | Your own erasure request (Art. 17 GDPR), objection to direct marketing (Art. 21) and request to name the recipients (Art. 19), transmitted unchanged in your name to every broker that concerns your country, in the broker's language and under the law of its seat, with only the details that broker needs. |
| **Replies handled** | Replies are matched through per-letter reply addresses and sorted by fixed rules: deleted, no data, blocked, identity check, form required, refused. A first identity question gets one standard answer based on Art. 12(6) GDPR; if the broker insists, or wants a form or a paper original, the case waits for you. Unclear replies are sorted by a person, without a legal assessment. |
| **Deadlines and repeats** | A reminder once the statutory period (or, where the law sets none, the 30 days asked for) has passed, a record when brokers stay silent, and a new round every 2, 3 or 6 months, including brokers added to the catalog later. |
| **Your data protected** | A data key per person, wrapped by rotating master keys that only a separate Rust vault holds; deleting the account shreds the key. Blind indexes, scrypt, TOTP, rate limits, an audit log, no tracking. |
| **Open catalog** | One JSON file per broker with the privacy contact, the details it needs and sources with quotes, validated in CI. |
| **Two languages** | Website, app and e-mails in English and German; letters in English, German, French, Spanish, Italian, Dutch and Polish, plus UK GDPR, Swiss FADP and CCPA variants. |

<p align="center">
  <img src="docs/assets/dashboard.png" width="860" alt="The overview: progress, the counts of brokers contacted, done and in progress, the history that ends on those counts, and the latest activity">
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
git clone https://github.com/SomnaiseResearch/tarnblau.git
cd tarnblau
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

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). The Tarnblau name, mark and pixel illustrations are
covered by the [trademark policy](TRADEMARKS.md). Stewarded by [Somnaise Research](https://github.com/SomnaiseResearch).
