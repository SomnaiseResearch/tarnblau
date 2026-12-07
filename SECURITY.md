# Security policy

Vergissmich stores personal data so that it can ask others to delete theirs. We treat every report seriously.

## Supported versions

Vergissmich is pre-1.0 software. Security fixes go to `main` and to the latest release; older snapshots receive no
guaranteed backports.

## Report a vulnerability privately

Do not disclose a suspected vulnerability in an issue, discussion, pull request, public fork or demo deployment.
Use GitHub's [private vulnerability reporting](https://github.com/SomnaiseResearch/forget-me/security/advisories/new).

Include, where it is safe:

- the affected component, version or commit;
- the impact, the preconditions and the smallest reproduction;
- a suggested fix, if you have one;
- your intended disclosure timeline.

Leave out credentials, personal data, broker replies and production details. Maintainers aim to acknowledge reports
within five business days, assess severity, coordinate a fix and agree on disclosure. This is a target, not a service
level agreement, and there is no bug bounty.

## Scope and authorisation

This policy covers the code in this repository: the web app, the API, the engine, the dispatcher, the inbound service,
the shared packages, the catalog tooling, the container definitions and the repository automation.

Publication of the source code is not permission to test a hosted service. Do not probe any live deployment without
the operator's explicit prior authorisation. Never send test requests to real data brokers.

## How data is protected

**Personal data at rest.** Profiles, identifiers, the signed authorisation, letters and replies are encrypted with a
per-person data key (AES-256-GCM). Each ciphertext is bound to its subject and its storage location through associated
data, so it cannot be moved to another row or account. Data keys are stored only in wrapped form, encrypted with a key
encryption key that is never stored in the database. In the container deployment only the vault service
(`services/vault`, Rust) holds the key encryption keys: it has no database access, wipes keys from memory after use,
caps unwraps per minute and logs only counts. The other services receive the data keys they need and cannot take the
master keys with them. Several key encryption keys can be configured at once, which allows rotation; a background job
re-wraps data keys with the active key. Deleting an account deletes its wrapped data key, which makes remaining ciphertext of that person unreadable.
Wrapped keys live in their own `keystore` schema so that they can be backed up separately and with a shorter retention.
The byte formats are documented in [docs/security/encryption.md](docs/security/encryption.md).

**Lookups on encrypted values** (sign-in address, reply matching, duplicate detection) use HMAC-SHA256 blind indexes
with purpose-separated keys derived by HKDF from a dedicated index secret.

**Account passwords** are hashed with scrypt (N=2^15, r=8, p=3, 16-byte salt) and transparently rehashed when the
parameters increase. Sign-in and sign-up responses do not reveal whether an address is registered, and failed sign-ins
for unknown addresses take as long as for known ones.

**Bearer secrets** that nobody chooses (session tokens, reply tokens) carry at least 100 bits from the operating
system's CSPRNG; session tokens carry 256 bits and are stored only as SHA-256 digests. One-time codes are stored as
digests, expire after 15 minutes and burn after five wrong attempts. TOTP secrets are encrypted; recovery codes are
stored as digests and work once.

**Sessions** live in `HttpOnly`, `SameSite=Lax` cookies with the `__Host-` prefix and `Secure` on HTTPS. They expire after
14 days without use and after 30 days at the latest. Export, deletion and disabling two-factor authentication require
a password confirmation within the last ten minutes.

**Requests from browsers** that change state must be JSON and come from the configured origin; the API sets a strict
content security policy, `no-store` caching and HSTS on HTTPS. Rate limits key on keyed hashes of IP addresses and
e-mail addresses; raw IP addresses are not stored by the application.

**Webhooks** for inbound mail require a valid Svix signature (Resend) or an HMAC relay signature with a five-minute
window. Replies are matched through unguessable per-message reply addresses; mail that fails DMARC or matches nothing
goes to operator review.

**What brokers receive.** Each broker gets only the identifiers it needs to locate a record, plus the authorisation
PDF, which contains the person's name, country and signing time but no contact data.

**Operator access.** Undecided replies are reviewed by operators; every look at a case is written to the audit log.

**Logs** are structured JSON and redact field names that usually carry personal data.

## Deployment responsibilities

Operators must keep the key material secret and backed up apart from database backups, run behind HTTPS, restrict
database access per service, keep the reverse proxy from logging request bodies, cookies or query strings, and test
restores. See [docs/self-hosting.md](docs/self-hosting.md).

## Good-faith research

Use local or explicitly authorised systems, minimise data access, avoid disruption and stop once a vulnerability is
demonstrated. Coordinate disclosure privately so that people can be protected before details are published.
