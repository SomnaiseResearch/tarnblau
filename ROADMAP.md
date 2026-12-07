# Roadmap

Vergissmich is pre-1.0. This roadmap states direction, not dates.

## Now

- Re-verify every broker in the catalog against its current privacy policy and grow the catalog with sourced entries
  for every EU country.
- Production container images and a Compose stack with Postgres, Caddy and horizontally scaled workers.
- Operator documentation: deployment, mail setup (sending and receiving), key management, backups and restores.

## Next

- Microservices in the languages that suit them: a Rust vault that holds the key encryption keys and performs all
  wrapping and unwrapping, a Go dispatcher for high-volume delivery, and a Rust inbound parser for untrusted mail.
- Optional model-assisted classification of broker replies with strict data minimisation, as a fallback before
  operator review.
- Complaint drafts for the data protection authority when a broker ignores a request.
- Family accounts: separate profiles and authorisations under one subscription.
- More letter languages (Swedish, Danish, Portuguese, Czech).

## Later

- Postal letters through an EU letter API for brokers without an electronic channel.
- Assisted opt-out forms with operator review.
- A public catalog API and data dumps for researchers and other privacy tools.

Proposals that change what is sent to brokers, add a processor or touch legal claims go through the process in
[GOVERNANCE.md](GOVERNANCE.md).
