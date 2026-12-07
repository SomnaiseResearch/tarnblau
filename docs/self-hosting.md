# Self-hosting

Tarnblau runs as a Docker Compose stack: Caddy terminates TLS, the web app, the API and the inbound service sit behind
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
- A domain for the site (for example `tarnblau.example`).
- Mail, in one of two ways:
  - **One ordinary mailbox** with SMTP and IMAP, for a private instance: no domain for mail, no DNS records, no
    account at a mail service. See [Mail through an ordinary mailbox](#mail-through-an-ordinary-mailbox).
  - **Your own mail domain**: a second domain or subdomain that receives replies (`TB_INBOUND_DOMAIN`, for example
    `in.tarnblau.example`, with an MX record pointing at your mail provider) and a mail provider that can send through
    SMTP or the Resend API. Received mail comes through a signed webhook or an IMAP mailbox at the provider, or from
    [your own mail server](#your-own-mail-server-profile-mail), which keeps replies off third-party servers.
- Check the data processing agreement of every provider and where it stores message content and logs.

## Install

```console
git clone https://github.com/SomnaiseResearch/tarnblau.git
cd tarnblau
cp .env.example .env
docker run --rm -v "$PWD:/app" -w /app node:24-bookworm-slim node --disable-warning=ExperimentalWarning packages/security/src/cli/generate-keys.ts >> .env
```

Edit `.env`:

| Variable | Value |
| --- | --- |
| `TB_ENV` | `production` (the services refuse to start with incomplete settings) |
| `TB_SITE_ADDRESS` | your domain, for example `tarnblau.example`; Caddy obtains certificates automatically |
| `TB_PUBLIC_ORIGIN` | `https://tarnblau.example` |
| `TB_APP_ORIGIN` | optional: an own host for the app, for example `https://app.tarnblau.example` (see below) |
| `POSTGRES_PASSWORD` | a long random password |
| `TB_OPERATOR_*` | the legal entity that sends requests: name, postal address, privacy e-mail, phone and register details for the imprint; name, address, `TB_OPERATOR_REGISTER` and `TB_OPERATOR_REPRESENTATIVE` also appear in the footer of every e-mail |
| `TB_REQUESTS_FROM`, `TB_ACCOUNT_FROM` | sender addresses on a domain with SPF, DKIM and DMARC set up at your provider |
| `TB_INBOUND_DOMAIN` | the domain that receives replies (`r-<token>@...`) |
| `TB_MAIL_TRANSPORT` | `smtp` with `TB_SMTP_URL`, or `resend` with `TB_RESEND_API_KEY` |
| Inbound | `TB_RESEND_WEBHOOK_SECRET` and `TB_RESEND_INBOUND_KEY` for Resend, `TB_INBOUND_RELAY_SECRET` for your own relay, or `TB_IMAP_URL` |

Keep `TB_MASTER_KEYS`, `TB_MASTER_KEY_ID`, `TB_INDEX_KEY` and `TB_VAULT_TOKEN` in a password manager or secret store
as well. Without the master keys the stored personal data cannot be decrypted. In the stack only the `vault` container
receives `TB_MASTER_KEYS`; Compose blanks it for every other service, which ask the vault for data keys instead
([how the vault works](security/encryption.md#the-vault-service)). `TB_VAULT_UNWRAPS_PER_MINUTE` (default 6000) caps
how many data keys the vault hands out per minute; raise it only if the activity log shows rate-limited requests.

Start:

```console
TB_SOURCE_REVISION=$(git rev-parse HEAD) docker compose up -d --build
docker compose ps
```

The `migrate` service applies the database migrations once and exits; every other service waits for it.
`TB_SOURCE_REVISION` is optional: the open source page then names and links the commit the instance runs.

The website renders most pages when its image is built, so `--build` passes `TB_PUBLIC_ORIGIN`, `TB_APP_ORIGIN` and
`TB_BRAND_NAME` into the build: canonical links, language alternates, the sitemap and the links into the app carry
them. Rebuild the `web` image after changing one of them.

### An own host for the app

By default the account pages and sign-in run next to the website (`tarnblau.example/de/anfragen`). To give the app
its own host, as in `app.tarnblau.example/de/anfragen`:

1. Point the host at the server with an A record (and AAAA, if the server has IPv6).
2. Add it to `TB_SITE_ADDRESS`, so Caddy serves it and obtains its certificate:
   `TB_SITE_ADDRESS=tarnblau.example, app.tarnblau.example`.
3. Set `TB_APP_ORIGIN=https://app.tarnblau.example` and rebuild and restart: `docker compose up -d --build`.

The app's pages then answer only on the app host, and the website's only on the others; each redirects to the
other. The session cookie is a `__Host-` cookie, so it stays on the app host. Mails link to the app on its host and
to the legal pages on the website. The older addresses with an `/app` prefix (such as `/de/app/anfragen`) redirect
to the new ones.

## Before you go live

The legal texts in `apps/web/content/legal/` are templates. Before you accept real users, decide and document the
following, and have a lawyer review the result:

- **Legal form and register data.** `TB_OPERATOR_NAME` includes the legal form, `TB_OPERATOR_ADDRESS` is an address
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
  you, this can be a legal service under the German Legal Services Act (RDG). Have this checked first. Until then,
  public sign-up stays closed in production; `TB_PUBLIC_SIGNUP=1` opens it. For a private instance, invite people
  from the admin console (see [Operators and admins](#operators-and-admins)), or list the addresses that may still
  join in `TB_SIGNUP_ALLOWLIST`, and send them the invitation link `/de/registrieren?invite` (`/en/signup?invite`);
  the public sign-up page keeps saying that sign-up is closed, and any other address gets the usual answer but no
  account and no mail. Empty the list once everybody has joined.
- **Changes to the terms.** The terms promise an e-mail at least six weeks before a change takes effect and, for
  changes that need consent, a question at the next sign-in. Send that e-mail yourself; the consent question is not
  built yet, so change the terms only in ways that do not need consent until it is. The accepted version is stored
  per account (`TERMS_VERSION` in `packages/core/src/legal.ts`, which must match the `updated` date of the terms).

The legal texts read these values from the environment of the `web` container at request time. Outside production a
missing value shows as "not configured" on the page. With `TB_ENV=production`, the legal pages fail until every
required value is set, and since the web healthcheck requests the privacy notice, the stack does not come up with an
incomplete notice. `npm test` checks that the texts use no other placeholders.

| Variable | Required in production | Shown as |
| --- | --- | --- |
| `TB_OPERATOR_NAME`, `TB_OPERATOR_ADDRESS`, `TB_OPERATOR_EMAIL`, `TB_OPERATOR_PHONE` | yes | operator and contact |
| `TB_OPERATOR_LEGAL_FORM` | yes | `natural-person`, or the legal form (`GmbH`, `UG`, `e.V.`, ...) |
| `TB_OPERATOR_REPRESENTATIVE`, `TB_OPERATOR_REGISTER` | for legal entities | imprint, footers of letters and mails |
| `TB_OPERATOR_VAT_ID`, `TB_OPERATOR_BUSINESS_ID`, `TB_OPERATOR_SUPERVISORY_AUTHORITY`, `TB_OPERATOR_PROFESSION`, `TB_OPERATOR_INSURANCE` | where they exist | imprint |
| `TB_OPERATOR_DPO`, `TB_OPERATOR_UK_REPRESENTATIVE`, `TB_OPERATOR_CH_REPRESENTATIVE` | where appointed | privacy notice |
| `TB_CONTENT_RESPONSIBLE_NAME`, `TB_CONTENT_RESPONSIBLE_ADDRESS` | if Section 18(2) MStV applies | imprint |
| `TB_HOSTING_PROVIDER`, `TB_HOSTING_LOCATION` | yes | privacy notice; locations as ISO country codes (`DE, FR`) |
| `TB_MAIL_PROVIDER`, `TB_MAIL_LOCATION`, `TB_INBOUND_PROVIDER`, `TB_INBOUND_LOCATION` | yes | privacy notice |
| `TB_BACKUP_PROVIDER`, `TB_BACKUP_LOCATION`, `TB_TRANSFER_BASIS` | if used | privacy notice |
| `TB_AUTHORITY_NAME`, `TB_AUTHORITY_ADDRESS`, `TB_AUTHORITY_WEBSITE` | yes | the competent data protection authority |
| `TB_RETENTION_SERVER_LOG_DAYS`, `TB_RETENTION_ACCESS_LOG_DAYS`, `TB_RETENTION_SUPPORT_MONTHS`, `TB_RETENTION_BACKUP_DAYS`, `TB_RETENTION_KEY_BACKUP_DAYS` | yes | retention periods |
| `TB_RETENTION_MAIL_PROVIDER_DAYS` | yes | days the mail provider keeps delivery records, or `domain` when it keeps them for as long as the sending domain is set up with it (Scaleway Transactional Email, for example) |
| `TB_RETENTION_SECURITY_LOG_MONTHS` | no, default `12` | the engine deletes security log entries after this period |
| `TB_VSBG` | yes | `willing` or `not-willing` to take part in consumer dispute resolution |
| `TB_VSBG_ADDRESS`, `TB_VSBG_WEBSITE` | with `willing` | the Universalschlichtungsstelle des Bundes |
| `TB_BFSG_EXEMPT` | no | `1` if you are a micro-enterprise (section 2 no. 17 BFSG: fewer than 10 people and at most 2 million euros turnover or balance sheet total); the accessibility statement then names the exemption of section 3(3) BFSG |

## Scale

```console
docker compose up -d --scale engine=4 --scale dispatcher=3
```

Workers coordinate through the Postgres job queue, so replicas never process the same job. The vault keeps no state
and can be scaled the same way; its unwrap cap then counts per replica. Each replica works on
`TB_ENGINE_CONCURRENCY` (default 4) or `TB_DISPATCH_CONCURRENCY` (default 8) jobs at a time. Add `api`, `web` or
`inbound` replicas the same way; Caddy balances across them. Keep one `inbound` replica while it polls IMAP
(`TB_IMAP_URL`). The dispatcher paces mail per recipient domain
(`TB_SEND_PER_DOMAIN_HOURLY`, default 60) and backs off when the provider rate-limits.

## Catalog monitor

The `catalog-monitor` service checks the broker catalog once a day: whether each privacy mail domain still has a mail
server (MX, or an address record), and whether websites, opt-out forms and sources still answer. It reads
`robots.txt` first, sends one request at a time per host with a pause in between and identifies itself as
`TarnblauCatalogMonitor/0.1 (+TB_PUBLIC_ORIGIN)`. An automated broker whose mail domain fails twice in a row is paused
(`TB_MONITOR_PAUSE_AFTER`, 0 disables pausing) and resumed once mail works again. Pauses set by operators are never
touched, and a broker an operator resumes stays resumed. Results are listed under "Catalog health" in the operator
console.

| Variable | Default | |
| --- | --- | --- |
| `TB_MONITOR_INTERVAL_HOURS` | `24` | Hours between runs |
| `TB_MONITOR_PAUSE_AFTER` | `2` | Failed mail checks in a row before an automated broker is paused |
| `TB_MONITOR_HTTP` | `1` | `0` limits the monitor to DNS checks |
| `TB_MONITOR_BROKERS` | | Comma-separated broker ids to check only those, for example after a correction |

## Receiving replies

- **Resend:** create a webhook to `https://tarnblau.example/inbound/resend` for `email.received`, `email.delivered`,
  `email.bounced` and `email.failed`, and set `TB_RESEND_WEBHOOK_SECRET` and `TB_RESEND_INBOUND_KEY`.
- **Own relay** (Postfix pipe, Cloudflare Email Workers, ...): POST the raw message to `/inbound/relay` with the header
  `x-tarnblau-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t." + body>` using `TB_INBOUND_RELAY_SECRET`.
- **IMAP:** set `TB_IMAP_URL=imaps://user:password@imap.example.org`; the inbound service polls the inbox every minute
  and deletes each message once it is stored encrypted (`TB_IMAP_AFTER_INGEST=move` moves it to `Processed`
  instead). Several `inbound` replicas may poll the same mailbox: the database keeps one copy of each mail, identified
  by its Message-ID. Delivery status notifications about our own letters are recognised and mark the letter as
  bounced, so a letter that never arrived goes to operator review instead of waiting for its deadline.
- **Own mail server:** the Compose profile `mail`, described in the next section.

## Mail through an ordinary mailbox

The simplest setup for an instance that you run for yourself and the people close to you. Create a mailbox that is
used only for Tarnblau, at a provider that offers SMTP and IMAP with an app password, and set:

```dotenv
TB_MAIL_MODE=mailbox
TB_REQUESTS_FROM=tarnblau-erika@mail.example
TB_ACCOUNT_FROM=tarnblau-erika@mail.example
TB_MAIL_TRANSPORT=smtp
TB_SMTP_URL=smtp://user:password@smtp.mail.example:587/?requireTLS=true
TB_IMAP_URL=imaps://user:password@imap.mail.example:993
TB_IMAP_AFTER_INGEST=move
TB_SEND_DAILY_LIMIT=100
```

Put the mailbox login in place of `user` and its app password in place of `password`. The login is usually the
full address: write its `@` as `%40` (`tarnblau-erika%40mail.example`), and other special characters of the password
percent-encoded too.
`?requireTLS=true` refuses to send if the server does not offer encryption.

How it differs from your own mail domain:

- Letters go out from the mailbox and carry no reply address of their own, so brokers answer the mailbox. Replies are
  matched through their thread headers (`In-Reply-To`, `References`) or, failing that, the request reference in the
  subject (`TB-XXXX-XXXX`), which the letters ask brokers to keep.
- Mail in the mailbox that belongs to no request is neither stored nor deleted; it stays where it is. Matched replies
  are stored encrypted and then deleted from the mailbox, or moved to `Processed` with `TB_IMAP_AFTER_INGEST=move`.
- As for every reply, a case changes automatically only for mail from the broker's own domains. A reply from a
  ticket system on another domain waits for an operator.
- Mailbox providers limit how many messages a mailbox may send a day, and the first round can be larger than that.
  Set `TB_SEND_DAILY_LIMIT` below your provider's limit: letters beyond it go out the next day (UTC), confirmation
  codes are never held back. Without it, a permanent refusal (`5xx`), which some providers send once their limit is
  reached, marks the letter as failed and the case then waits for you; a temporary one (`4xx`) is retried.
- In the legal settings, name the mailbox provider as `TB_MAIL_PROVIDER` and `TB_INBOUND_PROVIDER`.

## Your own mail server (profile `mail`)

The optional profile `mail` runs [docker-mailserver](https://github.com/docker-mailserver/docker-mailserver)
(Postfix and Dovecot) as the MX for broker replies. Replies then never sit on a third-party server: the inbound service
reads them over IMAPS on an internal network and deletes each one as soon as it is stored encrypted. The server only
receives. It has no submission port, signs nothing and never delivers mail to other servers; letters and account mail
keep going from the dispatcher to an EU mail provider (`TB_SMTP_URL`). Why:
[ADR 6](adr/0006-own-mail-server-for-receiving.md).

```mermaid
flowchart LR
  brokers([Broker mail servers]) -->|SMTP :25, STARTTLS| mail[mail: Postfix, Dovecot]
  mail -->|IMAPS :993, internal| inbound
  dispatcher -->|SMTP or API| provider[(EU mail provider)]
  caddy -->|certificate, via mail-certs| mail
```

The server accepts mail for:

- `r-<token>@TB_INBOUND_DOMAIN`, the reply addresses of the letters;
- the sender addresses `TB_REQUESTS_FROM` and `TB_ACCOUNT_FROM`, because some brokers answer the From address
  (`TB_MAIL_RECEIVE_SENDERS=0` turns this off when those domains receive mail elsewhere);
- `postmaster@` and `abuse@` of every domain it receives for and of its own host name, and `dmarc@` and `tlsrpt@` on
  the inbound domain. These land in the `reports@` mailbox.

Every other recipient, the system accounts of the container included, is rejected during the SMTP dialogue. Port 25
offers no login and relays nothing. SPF, DKIM and DMARC results are recorded for the inbound service and never used to
reject: a reply that fails DMARC goes to operator review instead.

Limits per client address: 20 parallel connections, and 60 connections, 120 messages and 300 recipients a minute.
Messages may be 25 MiB, because answers to access requests can carry large exports. The replies mailbox has a quota
of 2 GB and the reports mailbox one of 200 MB, so a flood cannot fill the disk; reports older than 90 days are deleted
every night.

### Requirements

- Inbound port 25 reachable from the internet. Some hosters block it by default; netcup's firewall, for example,
  ["blocks incoming and outgoing SMTP connections by default"](https://www.netcup.com/en/helpcenter/documentation/server/firewall)
  (accessed 2026-12-07). Outbound port 25 is not needed.
- A host name for the MX, for example `mx1.tarnblau.example`, with an A record to the server and the reverse DNS (PTR)
  of the server's IPv4 address set to the same name. The profile listens on IPv4 only; publish no AAAA record for it.
- Ports 80 and 443 reaching Caddy, which obtains the certificate of the MX host.
- About 1 GB of memory for the container (`mem_limit`); docker-mailserver needs at least 512 MB without ClamAV
  ([FAQ](https://docker-mailserver.github.io/docker-mailserver/latest/faq/)).

### Setup

1. Publish the [DNS records](#dns-records) and wait until they resolve.
2. Create the login of the inbound service: `npm run --silent keys -- --mail >> .env` (or the `docker run` command
   from [Install](#install) with `--mail` at the end). It is random and URL-safe; nothing has a default password.
   Without `--silent`, npm writes its own lines into the file and Compose can no longer read it.
3. Add to `.env` (Compose fills in `${...}` from lines above; `npm run dev` does not):

   ```dotenv
   COMPOSE_PROFILES=mail
   TB_MAIL_HOSTNAME=mx1.tarnblau.example
   TB_CADDYFILE=Caddyfile.mail
   TB_MTA_STS_HOSTS=mta-sts.in.tarnblau.example, mta-sts.letters.tarnblau.example, mta-sts.account.tarnblau.example
   TB_IMAP_URL=imaps://replies%40${TB_INBOUND_DOMAIN}:${TB_MAIL_IMAP_PASSWORD}@${TB_MAIL_HOSTNAME}:993
   ```

   `COMPOSE_PROFILES` makes every `docker compose` command include the profile. If the sender domains receive mail
   somewhere else, also set `TB_MAIL_RECEIVE_SENDERS=0` and list only `mta-sts.in.tarnblau.example` in
   `TB_MTA_STS_HOSTS`.
4. Start: `docker compose up -d`. On the first start the mail server waits until `mail-certs` has copied the
   certificate from Caddy (`docker compose logs mail-certs mail`).
5. Test from another machine, for example with [swaks](https://github.com/jetmore/swaks). The server expects a
   fully qualified HELO name and a sender domain that resolves:

   ```console
   swaks --server mx1.tarnblau.example --tls --helo check.tarnblau.example --from postmaster@tarnblau.example --to postmaster@in.tarnblau.example
   swaks --server mx1.tarnblau.example --tls --helo check.tarnblau.example --from postmaster@tarnblau.example --to someone@example.org
   ```

   The first must be accepted (`250`), the second must end with `554 5.7.1 <someone@example.org>: Relay access denied`.

### DNS records

Replace `tarnblau.example` with your domain and `203.0.113.25` with the server's IPv4 address. The layout keeps
replies (`in.`), letters (`letters.`) and account mail (`account.`) on their own subdomains, so each has its own
reputation and DMARC rollout. The DKIM and SPF records of `letters.` and `account.` come from your mail provider.

| Name | Type | Value | Purpose |
| --- | --- | --- | --- |
| `mx1.tarnblau.example` | A | `203.0.113.25` | The MX host (`TB_MAIL_HOSTNAME`) |
| PTR of `203.0.113.25` | PTR | `mx1.tarnblau.example` | Set at the hoster; must match the A record |
| `in.tarnblau.example` | MX | `10 mx1.tarnblau.example` | Replies to `r-<token>@` and the report addresses |
| `letters.tarnblau.example`, `account.tarnblau.example` | MX | `10 mx1.tarnblau.example` | Answers to the sender addresses (skip with `TB_MAIL_RECEIVE_SENDERS=0`) |
| `in.tarnblau.example`, `mx1.tarnblau.example` | TXT | `v=spf1 -all` | These names never send mail |
| `letters.tarnblau.example`, `account.tarnblau.example` | TXT | your provider's SPF record | They send through the provider |
| `_dmarc.in.tarnblau.example` | TXT | `v=DMARC1; p=reject; rua=mailto:dmarc@in.tarnblau.example` | The inbound domain never sends |
| `_dmarc.letters.tarnblau.example`, `_dmarc.account.tarnblau.example` | TXT | `v=DMARC1; p=none; rua=mailto:dmarc@in.tarnblau.example` | Then `quarantine`, then `reject` once the reports show only aligned mail |
| `_mta-sts.in.tarnblau.example` (and `letters.`, `account.`) | TXT | `v=STSv1; id=20261207T120000Z` | Change the id whenever the policy changes |
| `mta-sts.in.tarnblau.example` (and `letters.`, `account.`) | A or CNAME | your server | Caddy serves the MTA-STS policy |
| `_smtp._tls.in.tarnblau.example` (and `letters.`, `account.`) | TXT | `v=TLSRPTv1; rua=mailto:tlsrpt@in.tarnblau.example` | TLS reports from sending servers |

The three MTA-STS records of `letters.` and `account.` only belong here while this server receives their mail. With
`TB_MAIL_RECEIVE_SENDERS=0`, publish them for `in.` only, or the policy would point senders at the wrong MX. The
policy names one MX (`TB_MAIL_HOSTNAME`), so a second MX needs its own `mx:` line in `deploy/Caddyfile.mail` before
it goes into DNS.

Never publish a `ruf=` address: DMARC failure reports can contain message content. MTA-STS starts in mode `testing`
with a `max_age` of one day. After two weeks of clean TLS reports set `TB_MTA_STS_MODE=enforce` and
`TB_MTA_STS_MAX_AGE=604800`, then change the `id` records. Under `enforce`, sending servers that support MTA-STS
deliver only over TLS with a valid certificate, so a broken certificate stops replies.

### Warm-up

Receiving needs no warm-up. Sending does, whoever sends: a new domain and its letters build a reputation of their own.

- Register the domain and put the website online at least 30 days before the first letter; for that long, most threat
  intelligence companies
  ["will flag a newly registered domain"](https://www.spamhaus.com/resource-center/best-practice-for-owners-of-a-newly-registered-domain-part-3/).
- Start with a small daily volume and increase it step by step, Proofpoint advises
  ["no more than 2x the previous volume"](https://www.proofpoint.com/us/postmaster). Spread first rounds over several
  days and keep `TB_SEND_PER_DOMAIN_HOURLY` low at first.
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
  `openssl s_client -connect mx1.tarnblau.example:25 -starttls smtp </dev/null | openssl x509 -noout -enddate`.
  Caddy renews it and the mail server reloads it on its own.
- Watch the free space of the disk that holds the `mail_data` and `pgdata` volumes.
- Replies must not pile up. The inbound service logs `imap poll` with the number of stored messages, and
  `docker compose exec mail doveadm mailbox status -u replies@in.tarnblau.example messages INBOX` should stay near 0.
- Read the DMARC and TLS reports weekly. They arrive in the `reports@` mailbox, which nothing else reads:

  ```console
  docker compose exec mail doveadm -f table fetch -u reports@in.tarnblau.example 'uid date.received hdr.from hdr.subject' mailbox INBOX all
  docker compose exec -T mail doveadm -f tab fetch -u reports@in.tarnblau.example text mailbox INBOX uid 1 | tail -n +2 > report.eml
  ```

- `docker compose logs mail` shows the mail log. Docker keeps at most two files of 1 MB of it, and docker-mailserver
  rotates its own copy daily and keeps it for 7 days. Both contain reply and broker addresses.

### Backups

Nothing in the profile needs a backup. `deploy/mail/start.sh` writes the configuration in `mail_config` again from
the variables on every start, the server keeps no outgoing mail in `mail_state`, replies in `mail_data` are stored in
the database within a minute, and `mail-certs` copies the certificate into `mail_tls` again from Caddy. The only
secret is `TB_MAIL_IMAP_PASSWORD` in your env file, which your normal secret backup covers.

### Updates

`compose.yaml` pins docker-mailserver to an immutable rebuild tag and its digest (`17.0.0-r7@sha256:...`).
docker-mailserver publishes a new `-rN` tag when Debian security updates arrive. To update, look up the newest tag
(`docker buildx imagetools inspect ghcr.io/docker-mailserver/docker-mailserver:17.0.0-r8` returns the digest once it
exists), put tag and digest into `compose.yaml`, try it in the local test mode and run `docker compose up -d mail`.
Read the release notes before a new major version. Rspamd stays off until a release ships Rspamd 4.2.0 or later.

### Local test mode

`compose.mail-test.yaml` runs the profile without anything leaving the machine: letters and account mail go to
Mailpit as in the normal local test, the mail server presents a certificate from a throwaway local CA, and the inbound
service trusts that CA.

```dotenv
TB_MAIL_HOSTNAME=mx.tarnblau.test
TB_MAIL_SMTP_ADDRESS=127.0.0.1
TB_MAIL_SMTP_PORT=2525
TB_SMTP_URL=smtp://mailpit:1025
TB_IMAP_URL=imaps://replies%40${TB_INBOUND_DOMAIN}:${TB_MAIL_IMAP_PASSWORD}@${TB_MAIL_HOSTNAME}:993
```

```console
docker compose -f compose.yaml -f compose.mail-test.yaml --profile mail --profile local-mail up -d --build
```

Send a reply to the `Reply-To` address of a letter in Mailpit through `127.0.0.1:2525` (for example with swaks) and
the inbound service matches it within a minute.

### Variables

| Variable | Default | |
| --- | --- | --- |
| `TB_MAIL_HOSTNAME` | | Host name of the MX; must match its A and PTR records |
| `TB_MAIL_IMAP_PASSWORD` | | Login of the inbound service (`replies@TB_INBOUND_DOMAIN`), from `npm run --silent keys -- --mail` |
| `TB_MAIL_RECEIVE_SENDERS` | `1` | `0` if the sender domains receive mail elsewhere |
| `TB_MAIL_SMTP_ADDRESS`, `TB_MAIL_SMTP_PORT` | `0.0.0.0`, `25` | Where port 25 is published |
| `TB_MAIL_TLS` | `caddy` | `self-signed` is set by the local test mode |
| `TB_CADDYFILE` | `Caddyfile` | `Caddyfile.mail` adds the MX certificate and the MTA-STS policy |
| `TB_MAIL_CERT_ISSUER` | `acme` | `internal` uses Caddy's local CA, for tests |
| `TB_MTA_STS_HOSTS` | `mta-sts.TB_INBOUND_DOMAIN` | Host names that serve the MTA-STS policy, comma-separated |
| `TB_MTA_STS_MODE`, `TB_MTA_STS_MAX_AGE` | `testing`, `86400` | MTA-STS policy |
| `TB_IMAP_AFTER_INGEST` | `delete` | `move` keeps stored replies in the `Processed` folder |

## Operators and admins

Make a user an operator to see the review console, or an admin to also invite people:

```console
docker compose exec postgres psql -U tarnblau -d tarnblau -c "update users set role = 'operator' where id = '<user id>';"
docker compose exec postgres psql -U tarnblau -d tarnblau -c "update users set role = 'admin' where id = '<user id>';"
```

While public sign-up is closed, an admin invites people in the console: enter the address, copy the sign-up link
and send it yourself. Only that address can sign up through it; the service sends no invitation mail. The address is
stored encrypted with the system key and deleted once the account is confirmed, or after 30 days. Invitations work
next to `TB_SIGNUP_ALLOWLIST`, which needs a restart for every change.

## Backups and restores

The privacy notice promises that a deleted account becomes unreadable in backups once the key backups that still
hold its data key have expired (`TB_RETENTION_KEY_BACKUP_DAYS`), and that backups are deleted after
`TB_RETENTION_BACKUP_DAYS`. Keep the data keys out of the data backups so that this holds:

- Back up the data daily without the `keystore` schema, and keep these backups for `TB_RETENTION_BACKUP_DAYS`:

  ```console
  docker compose exec -T postgres pg_dump -U tarnblau -Fc --exclude-schema=keystore tarnblau > tarnblau-data.dump
  ```

- Back up the `keystore` schema on its own, keep these backups only for `TB_RETENTION_KEY_BACKUP_DAYS` (a few days)
  and store them apart from the data backups:

  ```console
  docker compose exec -T postgres pg_dump -U tarnblau -Fc --schema=keystore tarnblau > tarnblau-keys.dump
  ```

- Never keep a full dump with both schemas longer than the key backups. The wrapped data keys in it stay readable as
  long as the vault's master keys exist.
- Back up the master keys (`TB_MASTER_KEYS`) and the index key (`TB_INDEX_KEY`) apart from both, in your secret
  store. Without them no backup can be read; with them and a key backup, every account in it can.
- Restore both dumps into an empty database (`pg_restore -d tarnblau tarnblau-keys.dump`, then the data dump) and test
  this regularly. Deleting expired backups is part of the backup job; set its retention to the two values above.

## Updates

```console
git pull
TB_SOURCE_REVISION=$(git rev-parse HEAD) docker compose up -d --build
```

Migrations run automatically. Read the [changelog](../CHANGELOG.md) before upgrading across minor versions.

## Local test of the stack

Run the stack with a local Mailpit instead of a real provider:

```console
TB_SMTP_URL=smtp://mailpit:1025 docker compose --profile local-mail up -d --build
```

Mail is visible at <http://localhost:8025>. Never point a test stack at real brokers.

To look at every mail the system sends without running the stack, render them with synthetic data:

```console
npm run emails:preview -- --out .runtime/email-previews --mailpit http://localhost:8025
```

The command writes each mail as HTML and plain text with an `index.html` and, with `--mailpit`, also delivers them to
Mailpit through its HTTP API, letters with a sample authorisation attached.
