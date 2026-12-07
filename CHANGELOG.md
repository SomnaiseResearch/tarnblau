# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed

- Rebuilt the project as an npm-workspace monorepo (v2). The German-only prototype is preserved as the tag
  `prototype-v0`.

### Added

- Fully automatic removal: one authorisation, letters in seven languages for the GDPR plus UK GDPR, the Swiss FADP and
  the CCPA, automatic answers to identity requests, reminders after the statutory deadline and repeat rounds every 2,
  3 or 6 months.
- Engine, dispatcher and inbound services that share a Postgres job queue and scale horizontally.
- Per-person envelope encryption with key rotation and crypto-shredding on account deletion, blind indexes, scrypt
  passwords, TOTP two-factor authentication, rate limits and an audit log.
- Self-service export of all personal data and account deletion.
- Broker catalog v2: one JSON file per broker with sources and quotes, validated in CI.
- Website in English and German with a page per broker, country and category, guides, sitemap and structured data.
- Dashboard: setup wizard, progress, case timelines with letters and replies, settings and an operator review console.
- Open-source project setup: Apache-2.0, DCO and CLA checks, issue claims, CodeQL, dependency review and secret scans.
- HTML e-mails in the design of the website, next to the plain text: account mails and the weekly digest with the pixel
  night band, letters to brokers in a sober letterhead with exactly the words of the plain-text letter. No images,
  no remote content, one progressive style block; `npm run emails:preview` renders every mail and can send them to
  Mailpit.
- Optional Compose profile `mail` (docker-mailserver 17): an own MX for broker replies that the inbound service reads
  over IMAPS, with SPF, DKIM and DMARC checks, MTA-STS, a certificate from Caddy, rate limits and mailbox quotas. It
  only receives; letters and account mail still go through the mail provider. `compose.mail-test.yaml` tests it
  locally with Mailpit, and `npm run --silent keys -- --mail` creates its login.
- The inbound service deletes polled IMAP messages once they are stored (`FM_IMAP_AFTER_INGEST=move` keeps them in
  `Processed`), and one message that fails no longer holds up the others.
- Delivery status notifications about our letters are recognised: a letter that bounced is marked as such and its case
  goes to operator review instead of waiting for the deadline. The case page shows them as delivery failure notices.
- Received mail is stored once per Message-ID (unique index), so several inbound replicas may poll the same mailbox.

### Security

- One-time codes and two-factor recovery codes are stored as keyed hashes (blind-index key) instead of plain SHA-256,
  so the short codes cannot be recovered from a copy of the database. Recovery codes created before this change no
  longer work; create new ones in the settings.
- Letters keep a keyed digest of their content instead of a plain SHA-256; account mails keep none.
- The HTML-to-text conversion of incoming mail runs in linear time and decodes character references in one pass.
- A matched reply changes a case automatically only when it comes from one of the broker's own domains (its website,
  its privacy mailbox or the recipient of the letter) and does not fail DMARC; other replies go to operator review.
- A bounce that arrives after the broker has answered, or after the request was closed, no longer reopens it.
- Data minimisation by default (Art. 25(2) GDPR): each broker receives only the details it states it needs. Details a
  broker merely lists as helpful go to it only for the kinds the person switches on, and brokers that document
  nothing receive the name. The account e-mail address is used in requests only after an explicit choice, and every
  e-mail address can be removed again (migration 0004).
- Every retention period of the privacy notice is applied: unconfirmed sign-ups after 7 days, unconfirmed e-mail
  addresses after 30 days, unmatched mail after 30 days and security log entries after
  `FM_RETENTION_SECURITY_LOG_MONTHS` (default 12); account mail loses its content at the final delivery failure.
- Legal texts read providers, locations, the supervisory authority, retention periods and representatives from the
  configuration; in production an incomplete legal page fails and the web healthcheck with it.
- Sign-up records the accepted terms version, time, language and age confirmation, and stays closed in production
  until `FM_PUBLIC_SIGNUP=1`.
- The data export contains everything stored about a person: every authorisation with its PDF, sessions, excluded
  brokers, settings, the full security log and message metadata.
- One-click unsubscribe from the weekly summary (List-Unsubscribe, RFC 8058) with a signed link.
- Other names entered in the setup are named in requests; the birth date goes only where it is needed or allowed.
- Brokers that accept only a form or a letter are shown as such, with the form, the postal address and the
  authorisation, and no longer count as contacted or as "with our team". The site counts only brokers that
  production writes to.

### Fixed

- Log fields named `message`, `level`, `service` or `time` no longer replace the line's own keys; they are written as
  `field_message` and so on.
- The session cookie is renewed whenever the session is extended, so it lasts 14 days after the last use.
- Mail typesetting runs in linear time; the HTML mails keep link colours in Samsung Email, no longer wrap the code
  label, stack tiles and key value rows on phones, and show the business details of letters in both parts.
- Sign-in pages keep the scene below the text at every window height; long URLs in the operator console wrap.
