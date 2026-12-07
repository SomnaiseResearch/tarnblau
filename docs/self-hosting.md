# Self-hosting

Forget Me runs as a Docker Compose stack: Caddy terminates TLS, the web app, the API and the inbound service sit behind
it, and the engine and dispatcher workers scale horizontally. Postgres and the app containers sit on internal networks:
only Caddy (for HTTPS certificates), the dispatcher (to send mail), the inbound service (to poll IMAP) and the optional
[mail server](#your-own-mail-server-profile-mail) can reach the internet. The app containers run read-only, without
Linux capabilities and as the unprivileged `node` user.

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
- A mail provider that can send through SMTP or the Resend API. Received mail comes through a signed webhook or an IMAP
  mailbox at the provider, or from [your own mail server](#your-own-mail-server-profile-mail), which keeps replies off
  third-party servers. Check the provider's data processing agreement and where it stores message content and logs.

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
| `FM_OPERATOR_*` | the legal entity that sends requests: name, postal address, privacy e-mail, phone and register details for the imprint; name, address, `FM_OPERATOR_REGISTER` and `FM_OPERATOR_REPRESENTATIVE` also appear in the footer of every e-mail |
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
`inbound` replicas the same way; Caddy balances across them. Keep one `inbound` replica while it polls IMAP
(`FM_IMAP_URL`). The dispatcher paces mail per recipient domain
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
  and deletes each message once it is stored encrypted (`FM_IMAP_AFTER_INGEST=move` moves it to `Processed`
  instead). Several `inbound` replicas may poll the same mailbox: the database keeps one copy of each mail, identified
  by its Message-ID. Delivery status notifications about our own letters are recognised and mark the letter as
  bounced, so a letter that never arrived goes to operator review instead of waiting for its deadline.
- **Own mail server:** the Compose profile `mail`, described in the next section.

## Your own mail server (profile `mail`)

The optional profile `mail` runs [docker-mailserver](https://github.com/docker-mailserver/docker-mailserver)
(Postfix and Dovecot) as the MX for broker replies. Replies then never sit on a third-party server: the inbound service
reads them over IMAPS on an internal network and deletes each one as soon as it is stored encrypted. Keep sending
letters and account mail through an EU provider; the profile never delivers mail to recipient servers itself. Why:
[ADR 6](adr/0006-own-mail-server-for-receiving.md).

```mermaid
flowchart LR
  brokers([Broker mail servers]) -->|SMTP :25, STARTTLS| mail[mail: Postfix, Dovecot]
  mail -->|IMAPS :993, internal| inbound
  dispatcher -->|SMTP or API| provider[(EU mail provider)]
  dispatcher -.->|relay mode: submission :587, internal| mail
  mail -.->|relay mode| provider
  caddy -->|certificate, via mail-certs| mail
```

| Mode | What the mail server does |
| --- | --- |
| Receive (default) | Accepts mail for `r-<token>@FM_INBOUND_DOMAIN`, for the sender addresses (`FM_REQUESTS_FROM`, `FM_ACCOUNT_FROM`, because some brokers answer the From address), for postmaster and abuse, and for `dmarc@` and `tlsrpt@` on the inbound domain. Every other recipient is rejected during the SMTP dialogue. Port 25 offers no login and relays nothing. SPF, DKIM and DMARC results are recorded for the inbound service, never used to reject. |
| Relay (`FM_MAIL_RELAY_HOST` set) | In addition, the dispatcher can submit on port 587 (internal network only, STARTTLS and password). The mail server signs with your own DKIM keys and relays everything through the provider's SMTP relay. The dispatcher's login may only send as the two sender addresses. |

In relay mode the dispatcher marks a letter as sent once your server has accepted it, not once the provider has, so
delivery evidence still has to come from the provider. Use relay mode for your own DKIM keys or for local tests; for
letters in production, prefer pointing `FM_SMTP_URL` at the provider directly.

### Requirements

- Inbound port 25 reachable from the internet. Some hosters block it by default; netcup's firewall, for example,
  ["blocks incoming and outgoing SMTP connections by default"](https://www.netcup.com/en/helpcenter/documentation/server/firewall)
  (accessed 2026-12-07). Outbound port 25 is not needed.
- A host name for the MX, for example `mx1.forgetme.example`, with an A record to the server and the reverse DNS (PTR)
  of the server's IPv4 address set to the same name. The profile listens on IPv4 only; publish no AAAA record for it.
- Ports 80 and 443 reaching Caddy, which obtains the certificate of the MX host.
- About 1 GB of memory for the container (`mem_limit`); docker-mailserver needs at least 512 MB without ClamAV
  ([FAQ](https://docker-mailserver.github.io/docker-mailserver/latest/faq/)).

### Setup

1. Publish the [DNS records](#dns-records) and wait until they resolve.
2. Create the two logins: `npm run keys -- --mail >> .env` (or the `docker run` command from [Install](#install)
   with `--mail` at the end). They are random and URL-safe; nothing has a default password.
3. Add to `.env` (Compose fills in `${...}` from lines above; `npm run dev` does not):

   ```dotenv
   COMPOSE_PROFILES=mail
   FM_MAIL_HOSTNAME=mx1.forgetme.example
   FM_CADDYFILE=Caddyfile.mail
   FM_MTA_STS_HOSTS=mta-sts.in.forgetme.example, mta-sts.letters.forgetme.example, mta-sts.account.forgetme.example
   FM_IMAP_URL=imaps://replies%40${FM_INBOUND_DOMAIN}:${FM_MAIL_IMAP_PASSWORD}@${FM_MAIL_HOSTNAME}:993
   ```

   `COMPOSE_PROFILES` makes every `docker compose` command include the profile. If the sender domains receive mail
   somewhere else, also set `FM_MAIL_RECEIVE_SENDERS=0`.
4. Start: `docker compose up -d`. On the first start the mail server waits until `mail-certs` has copied the
   certificate from Caddy (`docker compose logs mail-certs mail`).
5. Test from another machine, for example with [swaks](https://github.com/jetmore/swaks). The server expects a
   fully qualified HELO name and a sender domain that resolves:

   ```console
   swaks --server mx1.forgetme.example --tls --helo check.forgetme.example --from postmaster@forgetme.example --to postmaster@in.forgetme.example
   swaks --server mx1.forgetme.example --tls --helo check.forgetme.example --from postmaster@forgetme.example --to someone@example.org
   ```

   The first must be accepted (`250`), the second must end with `554 5.7.1 <someone@example.org>: Relay access denied`.

Relay mode, optional: set the provider's relay and point the dispatcher at your server, then publish the DKIM
records the mail server created (`docker compose exec mail sh -c 'cat /tmp/docker-mailserver/opendkim/keys/*/fm1.txt'`).
The provider usually signs with its own key as well; keep its SPF and DKIM records.

```dotenv
FM_MAIL_RELAY_HOST=smtp.provider.example:587
FM_MAIL_RELAY_USER=<from the provider>
FM_MAIL_RELAY_PASSWORD=<from the provider>
FM_SMTP_URL=smtp://dispatcher%40${FM_INBOUND_DOMAIN}:${FM_MAIL_SUBMISSION_PASSWORD}@${FM_MAIL_HOSTNAME}:587?requireTLS=true
```

### DNS records

Replace `forgetme.example` with your domain and `203.0.113.25` with the server's IPv4 address. The layout keeps
replies (`in.`), letters (`letters.`) and account mail (`account.`) on their own subdomains, so each has its own
reputation and DMARC rollout.

| Name | Type | Value | Purpose |
| --- | --- | --- | --- |
| `mx1.forgetme.example` | A | `203.0.113.25` | The MX host (`FM_MAIL_HOSTNAME`) |
| PTR of `203.0.113.25` | PTR | `mx1.forgetme.example` | Set at the hoster; must match the A record |
| `in.forgetme.example` | MX | `10 mx1.forgetme.example` | Replies to `r-<token>@` and the report addresses |
| `letters.forgetme.example`, `account.forgetme.example` | MX | `10 mx1.forgetme.example` | Answers to the sender addresses |
| `in.forgetme.example`, `mx1.forgetme.example` | TXT | `v=spf1 -all` | These names never send mail |
| `letters.forgetme.example`, `account.forgetme.example` | TXT | your provider's SPF record | They send through the provider |
| `fm1._domainkey.letters.forgetme.example`, `fm1._domainkey.account.forgetme.example` | TXT | content of `fm1.txt` | Relay mode only, next to the provider's DKIM records |
| `_dmarc.in.forgetme.example` | TXT | `v=DMARC1; p=reject; rua=mailto:dmarc@in.forgetme.example` | The inbound domain never sends |
| `_dmarc.letters.forgetme.example`, `_dmarc.account.forgetme.example` | TXT | `v=DMARC1; p=none; rua=mailto:dmarc@in.forgetme.example` | Then `quarantine`, then `reject` once the reports show only aligned mail |
| `_mta-sts.in.forgetme.example` (and `letters.`, `account.`) | TXT | `v=STSv1; id=20261207T120000Z` | Change the id whenever the policy changes |
| `mta-sts.in.forgetme.example` (and `letters.`, `account.`) | A or CNAME | your server | Caddy serves the MTA-STS policy |
| `_smtp._tls.in.forgetme.example` (and `letters.`, `account.`) | TXT | `v=TLSRPTv1; rua=mailto:tlsrpt@in.forgetme.example` | TLS reports from sending servers |

Never publish a `ruf=` address: DMARC failure reports can contain message content. MTA-STS starts in mode `testing`
with a `max_age` of one day. After two weeks of clean TLS reports set `FM_MTA_STS_MODE=enforce` and
`FM_MTA_STS_MAX_AGE=604800`, then change the `id` records. Under `enforce`, sending servers that support MTA-STS
deliver only over TLS with a valid certificate, so a broken certificate stops replies.

### Warm-up

Receiving needs no warm-up. Sending does, whoever sends: a new domain and its letters build a reputation of their own.

- Register the domain and put the website online at least 30 days before the first letter; for that long, most threat
  intelligence companies
  ["will flag a newly registered domain"](https://www.spamhaus.com/resource-center/best-practice-for-owners-of-a-newly-registered-domain-part-3/).
- Start with a small daily volume and increase it step by step, Proofpoint advises
  ["no more than 2x the previous volume"](https://www.proofpoint.com/us/postmaster). Spread first rounds over several
  days and keep `FM_SEND_PER_DOMAIN_HOURLY` low at first.
- Move the DMARC policy of `letters.` and `account.` from `none` to `quarantine` to `reject` only when the aggregate
  reports show aligned results.
- This profile never sends from your own IP address. Doing so would need a clean network, a matching PTR record, a
  warm-up of [up to six weeks](https://docs.aws.amazon.com/ses/latest/dg/dedicated-ip-warming.html) and someone who
  looks after blocklists and feedback loops as a main job.

(Sources accessed 2026-12-07.)

### Monitoring

- `docker compose ps`: the healthcheck covers docker-mailserver's own services and the listeners on ports 25 and 993.
- Probe port 25 from outside every few minutes and alert after 15 minutes. Senders retry for days (Postfix
  [for five days](https://www.postfix.org/postconf.5.html#maximal_queue_lifetime) by default), so a short outage
  delays replies but loses none.
- Alert 14 days before the certificate expires:
  `openssl s_client -connect mx1.forgetme.example:25 -starttls smtp </dev/null | openssl x509 -noout -enddate`.
  Caddy renews it and the mail server reloads it on its own.
- Replies must not pile up. The inbound service logs `imap poll` with the number of stored messages, and
  `docker compose exec mail doveadm mailbox status -u replies@in.forgetme.example messages INBOX` should stay near 0.
- Relay mode: `docker compose exec mail postqueue -p` shows mail that the provider has not accepted yet.
- Read the DMARC and TLS reports weekly. They arrive in the `reports@` mailbox, which nothing else reads:

  ```console
  docker compose exec mail doveadm -f table fetch -u reports@in.forgetme.example 'uid date.received hdr.from hdr.subject' mailbox INBOX all
  docker compose exec -T mail doveadm -f tab fetch -u reports@in.forgetme.example text mailbox INBOX uid 1 | tail -n +2 > report.eml
  docker compose exec mail doveadm expunge -u reports@in.forgetme.example mailbox INBOX savedbefore 90d
  ```

- `docker compose logs mail` shows the mail log. Inside the container it is rotated daily and kept for 7 days.

### Backups

| Volume | Content | Backup |
| --- | --- | --- |
| `mail_config` | DKIM private keys, the generated configuration | After the first start and after every DKIM change; store it encrypted, like other secrets |
| `mail_state` | Postfix queue and state | Only needed in relay mode, for letters the provider has not accepted yet |
| `mail_data` | Mailboxes: replies until the next poll, the reports | Not needed; replies are stored in the database |
| `mail_tls` | Copy of the certificate | Not needed; `mail-certs` copies it again from Caddy |

```console
docker compose exec -T mail tar czf - -C /tmp/docker-mailserver . > mail-config.tar.gz
docker compose run --rm --no-deps -T --entrypoint tar mail xzf - -C /tmp/docker-mailserver < mail-config.tar.gz
```

The first command backs up `mail_config` from the running server, the second restores it into a new installation
before the first start. Without the backup, a new installation creates new DKIM keys and the DNS records must change.

To rotate the DKIM key, create the new one first, publish its record and switch once DNS has picked it up:

```console
docker compose run --rm --no-deps --entrypoint opendkim-genkey mail --bits=2048 --subdomains \
  --domain=letters.forgetme.example --selector=fm2 --directory=/tmp/docker-mailserver/opendkim/keys/letters.forgetme.example
```

Repeat for every sender domain, then set `FM_MAIL_DKIM_SELECTOR=fm2`, run `docker compose up -d mail` and keep the
`fm1` records for a week.

### Updates

`compose.yaml` pins docker-mailserver to an immutable rebuild tag and its digest (`17.0.0-r7@sha256:...`).
docker-mailserver publishes a new `-rN` tag when Debian security updates arrive. To update, look up the newest tag
(`docker buildx imagetools inspect ghcr.io/docker-mailserver/docker-mailserver:17.0.0-r8` returns the digest once it
exists), put tag and digest into `compose.yaml`, try it in the local test mode and run `docker compose up -d mail`.
Read the release notes before a new major version. Rspamd stays off until a release ships Rspamd 4.2.0 or later.

### Local test mode

`compose.mail-test.yaml` runs the profile without sending anything: the mail server relays every outgoing message to
Mailpit, presents a certificate from a throwaway local CA, and the dispatcher and the inbound service trust that CA.

```dotenv
FM_MAIL_HOSTNAME=mx.forgetme.test
FM_MAIL_SMTP_ADDRESS=127.0.0.1
FM_MAIL_SMTP_PORT=2525
FM_SMTP_URL=smtp://dispatcher%40${FM_INBOUND_DOMAIN}:${FM_MAIL_SUBMISSION_PASSWORD}@${FM_MAIL_HOSTNAME}:587?requireTLS=true
FM_IMAP_URL=imaps://replies%40${FM_INBOUND_DOMAIN}:${FM_MAIL_IMAP_PASSWORD}@${FM_MAIL_HOSTNAME}:993
```

```console
docker compose -f compose.yaml -f compose.mail-test.yaml --profile mail --profile local-mail up -d --build
```

Letters and account mail appear in Mailpit with their DKIM signatures. Send a reply to the `Reply-To` address of a
letter through `127.0.0.1:2525` (for example with swaks) and the inbound service matches it within a minute.

### Variables

| Variable | Default | |
| --- | --- | --- |
| `FM_MAIL_HOSTNAME` | | Host name of the MX; must match its A and PTR records |
| `FM_MAIL_IMAP_PASSWORD` | | Login of the inbound service (`replies@FM_INBOUND_DOMAIN`), from `npm run keys -- --mail` |
| `FM_MAIL_SUBMISSION_PASSWORD` | | Login of the dispatcher (`dispatcher@FM_INBOUND_DOMAIN`), relay mode only |
| `FM_MAIL_RELAY_HOST` | | Relay mode: the provider's SMTP relay, `host:port` |
| `FM_MAIL_RELAY_USER`, `FM_MAIL_RELAY_PASSWORD` | | Credentials for the relay; with them, TLS to the relay is mandatory |
| `FM_MAIL_RECEIVE_SENDERS` | `1` | `0` if the sender domains receive mail elsewhere |
| `FM_MAIL_DKIM_SELECTOR` | `fm1` | Selector of the DKIM keys (relay mode) |
| `FM_MAIL_SMTP_ADDRESS`, `FM_MAIL_SMTP_PORT` | `0.0.0.0`, `25` | Where port 25 is published |
| `FM_MAIL_TLS` | `caddy` | `self-signed` is set by the local test mode |
| `FM_CADDYFILE` | `Caddyfile` | `Caddyfile.mail` adds the MX certificate and the MTA-STS policy |
| `FM_MAIL_CERT_ISSUER` | `acme` | `internal` uses Caddy's local CA, for tests |
| `FM_MTA_STS_HOSTS` | `mta-sts.FM_INBOUND_DOMAIN` | Host names that serve the MTA-STS policy, comma-separated |
| `FM_MTA_STS_MODE`, `FM_MTA_STS_MAX_AGE` | `testing`, `86400` | MTA-STS policy |
| `FM_IMAP_AFTER_INGEST` | `delete` | `move` keeps stored replies in the `Processed` folder |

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

To look at every mail the system sends without running the stack, render them with synthetic data:

```console
npm run emails:preview -- --out .runtime/email-previews --mailpit http://localhost:8025
```

The command writes each mail as HTML and plain text with an `index.html` and, with `--mailpit`, also delivers them to
Mailpit through its HTTP API, letters with a sample authorisation attached.
