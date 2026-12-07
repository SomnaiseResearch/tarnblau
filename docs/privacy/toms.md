# Technical and organisational measures (Article 32 GDPR)

| Measure | Implementation |
| --- | --- |
| Encryption at rest | Per-person data keys, AES-256-GCM, location bound as associated data (`packages/security/src/envelope.ts`); key encryption keys outside the database (`FM_MASTER_KEYS`), rotation (`Vault.rotate`). |
| Pseudonymous lookups | HMAC-SHA256 blind indexes with purpose-separated HKDF keys. |
| Encryption in transit | HTTPS through Caddy with HSTS; SMTP with TLS as configured at the provider. Own mail server (profile `mail`): STARTTLS with TLS 1.2 or later on port 25, MTA-STS, IMAPS and submission only on an internal network, TLS required towards a relay that needs a login. |
| Erasure | Account deletion removes all rows and the wrapped data key (crypto-shredding); keystore backed up separately. |
| Data minimisation | Each broker receives only the identifiers it needs (`planRequests`); the authorisation PDF contains no contact data; job payloads contain ids only; logs redact personal fields. |
| Access control | Passwords as scrypt hashes; optional TOTP; sessions in `HttpOnly` `__Host-` cookies; password confirmation for export, deletion and disabling 2FA; operator role for the review console. |
| Accountability | Audit log of account and operator events; every operator view of a case is logged. |
| Availability | Stateless services with replicas; Postgres backups (operator); job leases recover from crashed workers. |
| Resilience against abuse | Postgres-backed rate limits on sign-up, sign-in, codes and resets; enumeration-resistant responses; e-mail addresses must be verified before requests mention them. |
| Testing | Unit and end-to-end tests in CI; CodeQL, dependency review, Trivy and full-history secret scans. |
| Organisational | Least privilege for operators, documented breach response, regular restore tests (operator). |
