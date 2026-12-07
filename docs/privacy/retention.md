# Retention

| Data | Kept | Removed by |
| --- | --- | --- |
| Account, profile, identifiers, authorisation | Until account deletion or removal by the user | API (`DELETE /api/account`), with immediate key shredding |
| Letter texts (outgoing) | 400 days after creation | Engine retention sweep (`apps/engine/src/maintenance.ts`) |
| Reply texts (incoming) | 180 days after receipt | Engine retention sweep |
| Unmatched incoming mail | 30 days | Engine retention sweep |
| Replies on the own mail server (profile `mail`) | Until the inbound service has stored them encrypted (about one minute) | Inbound service, right after storing (`FM_IMAP_AFTER_INGEST=delete`) |
| DMARC and TLS reports, postmaster and abuse mail (profile `mail`) | Until the operator deletes them (recommendation: 90 days) | Operator (`doveadm expunge`) |
| Mail server log (profile `mail`) | 7 days, rotated daily | docker-mailserver log rotation |
| Account e-mails (codes, notices) | Until delivered | Dispatcher, right after sending |
| Sessions | 14 days idle, 30 days absolute | Engine sweep |
| One-time codes, rate-limit windows | 1 day after expiry | Engine sweep |
| Dead jobs | 30 days | Engine sweep |
| Case metadata (dates, states, outcomes) | Until account deletion | Cascading delete |
| Audit log | Until account deletion (account events) | Cascading delete; operator events without user stay |

Backups follow the operator's policy. Keep the `keystore` schema backup on a shorter retention than data backups so
that deleted accounts become unreadable in older backups.
