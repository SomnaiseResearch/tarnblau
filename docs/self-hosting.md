# Self-hosting

This guide is being completed together with the production container images. Until then, run the services from
source as described in the [quick start](../README.md#quick-start) and keep the default Mailpit transport, which
delivers nothing to real brokers.

Before accepting real users you need:

1. A server in the EU, a domain and HTTPS.
2. Postgres 17 with a backup plan, plus a separate backup of the `keystore` schema with a short retention.
3. A mail provider for sending (SMTP or Resend) and receiving replies on a dedicated domain (`FM_INBOUND_DOMAIN`), through
   a signed webhook or IMAP.
4. Key material from `npm run keys`, kept in a secret manager.
5. Your operator details in the `FM_OPERATOR_*` variables and reviewed legal texts (see [privacy/README.md](privacy/README.md)).
