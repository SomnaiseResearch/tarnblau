# Contributing to Vergissmich

Thank you for helping people get their data back. Bug fixes, tests, documentation, translations, catalog entries and
well-bounded features are all welcome.

All participation follows the [Code of Conduct](CODE_OF_CONDUCT.md). Report vulnerabilities privately as described in
[SECURITY.md](SECURITY.md).

## Where to start

- **Add or correct a data broker.** The most valuable contribution for many people. See [Catalog entries](#catalog-entries).
- **Translate.** Interface strings live in `apps/web/messages/{en,de}.json`, letters in `packages/core/src/letters/`.
- **Pick an issue** labelled [`good first issue`](https://github.com/SomnaiseResearch/forget-me/labels/good%20first%20issue).

Small fixes can go straight to a pull request. Open an issue or discussion first for a new dependency, a new external
service, a schema change, a change to what is sent to brokers, or a legal claim.

## Claim an issue before you build it

Comment `/claim` (the whole comment) on an open, unclaimed issue. A bot assigns you and adds the `claimed` label.
`/unclaim` hands it back. One claim per issue, at most three open claims per person, and a claim expires after 14 days
without activity.

## Three gates for every contribution

1. **Sign off every commit** with `git commit -s`. The sign-off certifies the [Developer Certificate of Origin](DCO).
2. **Accept the CLA** by posting the sentence from [CLA.md](CLA.md) as a standalone comment on your pull request.
3. **Pass the checks.** CI, CodeQL, dependency review and the security scans run on every pull request.

Use Conventional Commit subjects (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`) and keep each pull request
focused. Fill in every section of the pull-request template.

## Local setup

Requirements: Node.js 24 (see `.nvmrc`), npm, Docker for Postgres and Mailpit.

```console
npm ci
cp .env.example .env
npm run --silent keys >> .env
npm run dev:infra        # Postgres on :55432, Mailpit on :8025 (catches every e-mail)
npm run dev              # API :4001, inbound :4002, engine, dispatcher, web :3000
```

Open <http://localhost:3000>. Every e-mail, including the requests to brokers, lands in Mailpit at
<http://localhost:8025>; nothing leaves your machine. The catalog is still being re-verified, so `.env.example` lets you
set `FM_SEND_TO_UNVERIFIED_BROKERS=1` for local testing; production refuses it.

## Checks

```console
npm run lint             # Biome: lint and format
npm run typecheck        # every workspace
npm test                 # Vitest, PGlite in-process Postgres, no Docker needed
npm run catalog:check    # validates every broker file and the generated bundle
npm run build --workspace @forget-me/web
```

## Repository layout

| Path | What it is |
| --- | --- |
| `apps/web` | Next.js website and app (next-intl, Tailwind, shadcn/ui) |
| `apps/api` | Hono HTTP API: accounts, onboarding, dashboard, export, deletion, operator console |
| `apps/engine` | Plans cases, writes letters, applies replies, deadlines and repeat rounds |
| `apps/dispatcher` | Delivers queued messages through SMTP or Resend |
| `apps/inbound` | Receives broker replies (webhooks or IMAP) and matches them to requests |
| `packages/core` | Domain logic: planning, letters in seven languages, reply classifier, case transitions |
| `packages/catalog` | Broker catalog: one JSON file per broker, schema, bundle build |
| `packages/security` | Envelope encryption, blind indexes, passwords, tokens, TOTP |
| `packages/db` | Postgres schema, SQL migrations, the shared job queue |
| `packages/platform` | Configuration, logging, key vault and encrypted repositories |
| `packages/mail`, `packages/documents` | Mail transports and parsing; the authorisation PDF |
| `services/vault` | Rust key custody service (`cargo test` there; Docker builds run the tests too) |
| `services/catalog-monitor` | Go catalog monitor (`go test ./...` there) |

Services talk only through Postgres: domain tables plus a `jobs` table claimed with `FOR UPDATE SKIP LOCKED`. Job
payloads carry ids, never personal data. That keeps services replaceable, including by implementations in other
languages.

## Catalog entries

Each broker is one file in `packages/catalog/brokers/<id>.json`, validated by `packages/catalog/src/schema.ts` (your
editor picks up `packages/catalog/schema/broker.schema.json`). Rules:

- Every fact needs a source: a public page and a short verbatim quote in `sources[].evidence`.
- `automation: "email"` needs a published privacy or rights e-mail address. Under GDPR Article 12(2) a request to that
  address is valid even when the company prefers a form.
- Summaries and notes in English and German, neutral and factual, without en or em dashes.
- Respect `robots.txt` when you research, and never submit forms, create accounts or contact brokers for research.
- After editing, run `npm run build --workspace @forget-me/catalog` and commit the regenerated bundle.

## Engineering standards

- Code, comments, commits and docs in English; user-facing text in English and German.
- Strict TypeScript, no `any` without a reason in a comment.
- Personal data only through the encrypted repositories in `packages/platform`; never in logs, job payloads or errors.
- Tests for behaviour changes; the end-to-end flow test in `apps/engine/test/flow.test.ts` covers the whole pipeline.
- Accessible names, keyboard support and clear loading, error and empty states in the UI.

## Pull-request evidence

State the problem and the chosen behaviour, the affected services, the exact validation commands, migration or
compatibility impact, and the privacy and security effects. Include screenshots for UI changes using synthetic data
only.
