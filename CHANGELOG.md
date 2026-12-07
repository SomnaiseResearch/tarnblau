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

### Security

- One-time codes and two-factor recovery codes are stored as keyed hashes (blind-index key) instead of plain SHA-256,
  so the short codes cannot be recovered from a copy of the database. Recovery codes created before this change no
  longer work; create new ones in the settings.
- Letters keep a keyed digest of their content instead of a plain SHA-256; account mails keep none.
- The HTML-to-text conversion of incoming mail runs in linear time and decodes character references in one pass.
