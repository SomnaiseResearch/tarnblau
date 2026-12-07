# Retention

These are the periods the privacy notice states. Values in `{{...}}` are operator settings (`TB_RETENTION_*`, see
docs/self-hosting.md); in production the legal pages refuse to render until they are set. Entries marked "planned"
are not removed automatically yet.

| Data | Kept | Removed by |
| --- | --- | --- |
| Rate-limit entries | 1 day | Engine sweep (`cleanupExpired`) |
| Sign-ups that are never confirmed | 7 days | Engine sweep, together with the data key |
| E-mail addresses added to a profile but never confirmed | 30 days | Engine sweep |
| Sessions | Until they expire (14 days idle, 30 days absolute; the cookie lasts 14 days from sign-in) | Engine sweep |
| One-time codes | 1 day after they expire (they expire after 15 minutes) | Engine sweep |
| Account e-mails (content) | Until the mail provider accepted them; immediately if delivery finally fails | Dispatcher after sending or after the final failure; the confirmation of an account deletion leaves no row at all |
| Delivery records at the mail provider | `{{retention.mailProviderDays}}` days, or as long as the sending domain is set up with the provider (`domain`) | Mail provider settings |
| Letter texts (outgoing) | 400 days after they were written | Engine retention sweep (`apps/engine/src/maintenance.ts`) |
| Reply texts (incoming) | 180 days after receipt | Engine retention sweep |
| Copies of incoming mail at the inbound provider or on the own mail server (profile `mail`) | Deleted right after they are stored | Inbound service: IMAP messages are expunged once stored (`TB_IMAP_AFTER_INGEST=move` keeps them in `Processed` instead); deleting at a webhook provider through its API is planned |
| Dates, states and hashes of letters and replies | Until account deletion | Cascading delete |
| Mail to reply addresses that cannot be assigned, including replies after account deletion | 30 days, completely | Engine sweep deletes the rows |
| Security log | `TB_RETENTION_SECURITY_LOG_MONTHS` months after the event (default 12) | Engine sweep |
| Technical logs of the servers (may contain account IDs) | `{{retention.serverLogDays}}` days | Container log rotation |
| Access logs of the reverse proxy or hosting provider | `{{retention.accessLogDays}}` days | Proxy or hosting configuration |
| Messages to the operator | `{{retention.supportMonths}}` months after the matter is closed | Operator |
| Backups | `{{retention.backupDays}}` days | Operator backup job, without the `keystore` schema |
| Backups of the keys (`keystore` schema) | `{{retention.keyBackupDays}}` days | Separate operator backup job |
| DMARC and TLS reports, postmaster and abuse mail (profile `mail`) | Until the operator deletes them (recommendation: 90 days) | Operator (`doveadm expunge`) |
| Mail server log (profile `mail`) | 7 days, rotated daily | docker-mailserver log rotation |
| Dead jobs | 30 days | Engine sweep |
| All other account and profile data, including the authorisation | Until account deletion or removal by the user | API (`DELETE /api/account`), with immediate key shredding |
| Invoices and accounting records (only with paid plans) | Booking records 8 years, business letters 6 years from the end of the calendar year | Not built yet; to be confirmed by a tax adviser |

Keep the key backups on a much shorter retention than the data backups. Once no key backup with a person's data key
remains, their data in older data backups can no longer be read.
