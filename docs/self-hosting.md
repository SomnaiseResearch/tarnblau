# Self-hosting

Forget Me runs as a Docker Compose stack: Caddy terminates TLS, the web app, the API and the inbound service sit behind
it, and the engine and dispatcher workers scale horizontally. Postgres and the app containers sit on internal networks:
only Caddy (for HTTPS certificates), the dispatcher (to send mail) and the inbound service (to poll IMAP) can reach the
internet. The app containers run read-only, without Linux capabilities and as the unprivileged `node` user.

```mermaid
flowchart LR
  internet((Internet)) --> caddy[caddy :443]
  caddy --> web
  caddy -->|/api| api
  caddy -->|/inbound| inbound
  api --> pg[(postgres)]
  inbound --> pg
  engine1[engine x N] --> pg
  dispatcher1[dispatcher x N] --> pg
  dispatcher1 --> mail[(mail provider)]
  mail -->|webhook or IMAP| inbound
```

## Requirements

- A Linux server in the EU with Docker Engine and Compose v2, ports 80 and 443 open, 2 vCPU and 4 GB RAM to start.
- A domain for the site (for example `forgetme.example`) and a second domain or subdomain that receives replies
  (`FM_INBOUND_DOMAIN`, for example `in.forgetme.example`, with an MX record pointing at your mail provider).
- A mail provider that can send through SMTP or the Resend API and deliver received mail through a signed webhook or
  an IMAP mailbox. Check its data processing agreement and where it stores message content and logs.

## Install

```console
git clone https://github.com/SomnaiseResearch/forget-me.git
cd forget-me
cp .env.example .env
docker run --rm -v "$PWD:/app" -w /app node:24-bookworm-slim node --disable-warning=ExperimentalWarning packages/security/src/cli/generate-keys.ts >> .env
```

Edit `.env`:

| Variable | Value |
| --- | --- |
| `FM_ENV` | `production` (the services refuse to start with incomplete settings) |
| `FM_SITE_ADDRESS` | your domain, for example `forgetme.example`; Caddy obtains certificates automatically |
| `FM_PUBLIC_ORIGIN` | `https://forgetme.example` |
| `POSTGRES_PASSWORD` | a long random password |
| `FM_OPERATOR_*` | the legal entity that sends requests: name, postal address, privacy e-mail, phone and register details for the imprint |
| `FM_REQUESTS_FROM`, `FM_ACCOUNT_FROM` | sender addresses on a domain with SPF, DKIM and DMARC set up at your provider |
| `FM_INBOUND_DOMAIN` | the domain that receives replies (`r-<token>@...`) |
| `FM_MAIL_TRANSPORT` | `smtp` with `FM_SMTP_URL`, or `resend` with `FM_RESEND_API_KEY` |
| Inbound | `FM_RESEND_WEBHOOK_SECRET` and `FM_RESEND_INBOUND_KEY` for Resend, `FM_INBOUND_RELAY_SECRET` for your own relay, or `FM_IMAP_URL` |

Keep `FM_MASTER_KEYS`, `FM_MASTER_KEY_ID`, `FM_INDEX_KEY` and `FM_VAULT_TOKEN` in a password manager or secret store
as well. Without the master keys the stored personal data cannot be decrypted. In the stack only the `vault` container
receives `FM_MASTER_KEYS`; Compose blanks it for every other service, which ask the vault for data keys instead
([how the vault works](security/encryption.md#the-vault-service)). `FM_VAULT_UNWRAPS_PER_MINUTE` (default 6000) caps
how many data keys the vault hands out per minute; raise it only if the activity log shows rate-limited requests.

Start:

```console
docker compose up -d --build
docker compose ps
```

The `migrate` service applies the database migrations once and exits; every other service waits for it.

## Before you go live

The legal texts in `apps/web/content/legal/` are templates. Before you accept real users, decide and document the
following, and have a lawyer review the result:

- **Legal form and register data.** `FM_OPERATOR_NAME` includes the legal form, `FM_OPERATOR_ADDRESS` is an address
  where legal documents can be served (no P.O. box), and the representatives, the register entry and the VAT or
  business identification number are set where they exist. Fictitious example: Muster Datenschutz UG
  (haftungsbeschränkt), Musterstraße 1, 12345 Musterstadt. Vertreten durch die Geschäftsführerin Erika Mustermann
  (Anschrift wie oben). Registereintrag: Amtsgericht Musterstadt, HRB 12345.
- **Data protection officer and impact assessment.** Decide whether you have to appoint a data protection officer and
  whether you need a data protection impact assessment ([screening](privacy/dpia-screening.md)). Record both decisions
  with their reasons in your [record of processing activities](privacy/records-of-processing.md).
- **Representatives.** Decide whether you need a representative in the United Kingdom (Art. 27 UK GDPR) or in
  Switzerland (Art. 14 FADP), and name them in the privacy notice if so.
- **Supervisory authority.** The privacy notice names the data protection authority that is competent for you.
- **Service providers.** Conclude a data processing agreement (Art. 28 GDPR) with the hosting, backup, mail delivery and
  inbound mail providers, and note where each of them processes data and how long it keeps message content and logs.
- **Retention.** Set the periods the privacy notice leaves open: delivery records at the mail provider, the security
  log, server logs, proxy access logs, support messages, backups and key backups. [retention.md](privacy/retention.md)
  lists every period.
- **Consumer dispute resolution.** Decide whether you take part in proceedings before a consumer dispute resolution
  body, and set the matching statement in the terms. Do not add a link to the former EU online dispute resolution
  platform (ec.europa.eu/consumers/odr). It was discontinued on 20 July 2025 under Regulation (EU) 2024/3228. When a
  complaint cannot be resolved, use the [template for unresolved consumer disputes](support/vsbg-37.md).
- **Person responsible for editorial content.** If the guides or the broker directory count as journalistic and
  editorial content (Section 18(2) MStV), name a responsible person in the imprint. The person needs permanent
  residence in Germany, must not have lost the ability to hold public office by court ruling, must have full legal
  capacity and must be prosecutable without restriction; several persons can only be named together with their areas
  of responsibility.
- **Accessibility.** Assess whether the Barrierefreiheitsstärkungsgesetz (BFSG) applies to you or whether you are exempt
  as a micro-enterprise, and complete the accessibility statement with the result of an accessibility check.
- **Legal services.** If you file requests for people other than yourself, your family, neighbours or people close to
  you, this can be a legal service under the German Legal Services Act (RDG). Have this checked first.

The legal texts contain placeholders for these values, for example `{{retention.backupDays}}` or `{{authority.name}}`.
Until the site reads them from the configuration, they appear on the page as written, so a missing value stays
visible.

## Scale

```console
docker compose up -d --scale engine=4 --scale dispatcher=3
```

Workers coordinate through the Postgres job queue, so replicas never process the same job. The vault keeps no state
and can be scaled the same way; its unwrap cap then counts per replica. Each replica works on
`FM_ENGINE_CONCURRENCY` (default 4) or `FM_DISPATCH_CONCURRENCY` (default 8) jobs at a time. Add `api`, `web` or
`inbound` replicas the same way; Caddy balances across them. The dispatcher paces mail per recipient domain
(`FM_SEND_PER_DOMAIN_HOURLY`, default 60) and backs off when the provider rate-limits.

## Catalog monitor

The `catalog-monitor` service checks the broker catalog once a day: whether each privacy mail domain still has a mail
server (MX, or an address record), and whether websites, opt-out forms and sources still answer. It reads
`robots.txt` first, sends one request at a time per host with a pause in between and identifies itself as
`ForgetMeCatalogMonitor/0.1 (+FM_PUBLIC_ORIGIN)`. An automated broker whose mail domain fails twice in a row is paused
(`FM_MONITOR_PAUSE_AFTER`, 0 disables pausing) and resumed once mail works again. Pauses set by operators are never
touched, and a broker an operator resumes stays resumed. Results are listed under "Catalog health" in the operator
console.

| Variable | Default | |
| --- | --- | --- |
| `FM_MONITOR_INTERVAL_HOURS` | `24` | Hours between runs |
| `FM_MONITOR_PAUSE_AFTER` | `2` | Failed mail checks in a row before an automated broker is paused |
| `FM_MONITOR_HTTP` | `1` | `0` limits the monitor to DNS checks |
| `FM_MONITOR_BROKERS` | | Comma-separated broker ids to check only those, for example after a correction |

## Receiving replies

- **Resend:** create a webhook to `https://forgetme.example/inbound/resend` for `email.received`, `email.delivered`,
  `email.bounced` and `email.failed`, and set `FM_RESEND_WEBHOOK_SECRET` and `FM_RESEND_INBOUND_KEY`.
- **Own relay** (Postfix pipe, Cloudflare Email Workers, ...): POST the raw message to `/inbound/relay` with the header
  `x-forget-me-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t." + body>` using `FM_INBOUND_RELAY_SECRET`.
- **IMAP:** set `FM_IMAP_URL=imaps://user:password@imap.example.org`; the inbound service polls the inbox every minute
  and moves processed mail to `Processed`.

## Operators

Make a user an operator to see the review console:

```console
docker compose exec postgres psql -U forgetme -d forgetme -c "update users set role = 'operator' where id = '<user id>';"
```

## Backups and restores

- Back up the database daily (`docker compose exec postgres pg_dump -U forgetme -Fc forgetme > forgetme.dump`).
- Back up the `keystore` schema separately with a short retention (`pg_dump -n keystore`). When a person deletes their
  account, their data stays unreadable in older data backups once no keystore backup with their key remains.
- Store the key material apart from both. Test a restore regularly.

## Updates

```console
git pull
docker compose up -d --build
```

Migrations run automatically. Read the [changelog](../CHANGELOG.md) before upgrading across minor versions.

## Local test of the stack

Run the stack with a local Mailpit instead of a real provider:

```console
FM_SMTP_URL=smtp://mailpit:1025 docker compose --profile local-mail up -d --build
```

Mail is visible at <http://localhost:8025>. Never point a test stack at real brokers.
