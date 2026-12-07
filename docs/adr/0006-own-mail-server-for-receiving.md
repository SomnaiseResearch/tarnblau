# 6. Own mail server for receiving replies, a provider for sending

Date: 2026-12-07 · Status: accepted

## Context

The dispatcher sends formal GDPR letters to the privacy mailboxes of hundreds of companies, 50 to 150 per user and
round, plus account mail to users. Brokers answer to `r-<token>@FM_INBOUND_DOMAIN`. Statutory deadlines start when a
letter arrives, so letters have to reach the inbox; replies contain personal data, so where they are stored matters.
Until now both directions needed an external provider: SMTP or Resend for sending, and a signed relay, a Resend webhook
or a provider's IMAP mailbox for receiving.

Sending from an own IP address means earning the trust of the large mailbox providers first. Most broker privacy
domains are hosted there: of the 354 privacy mail domains of active catalog brokers, 128 had their MX at Microsoft and
127 at Google (DNS lookup on 2026-12-07, together 72 %). Their filters, and Proofpoint, document that they distrust
new sending IPs: Exchange Online defers them in a
["probation period"](https://learn.microsoft.com/en-us/troubleshoot/exchange/email-delivery/ndr/fix-error-code-451-4-7-500-699-asxxx-in-exchange-online),
and Proofpoint writes that ["emails sent from new IPs are often marked as spam"](https://www.proofpoint.com/us/postmaster).
Our volume, hundreds to a few thousand letters a day per mailbox provider, is also below what a dedicated IP needs to
keep a reputation: Amazon SES advises
["around 1,000 emails every day to each email provider"](https://docs.aws.amazon.com/ses/latest/dg/dedicated-ip-warming.html)
(all accessed 2026-12-07). Receiving has none of these problems, because a sending server does not check the
reputation of the server it delivers to.

## Decision

- An optional Compose profile `mail` runs [docker-mailserver](https://github.com/docker-mailserver/docker-mailserver)
  17 as the MX for replies, pinned to the immutable rebuild tag `17.0.0-r7` and its digest. Postfix accepts mail only
  for the reply addresses (`r-` and 20 base32 characters, exactly what `replyTokenFrom` matches), the sender addresses,
  postmaster, abuse and the DMARC and TLS report addresses. It rejects every other recipient during the SMTP dialogue,
  offers no login on port 25 and relays nothing for unauthenticated clients.
- OpenDKIM, OpenDMARC and policyd-spf verify incoming mail and record the results; nothing is rejected because of them,
  as the inbound service already sends replies that fail DMARC to operator review. Authentication-Results headers that
  a sender brings along are removed before our own are added.
- The inbound service reads the replies over IMAPS on an internal network (`FM_IMAP_URL`) and deletes each message as
  soon as it is stored encrypted (`FM_IMAP_AFTER_INGEST`, default `delete`).
- Letters and account mail keep going out from the dispatcher through an EU provider (`FM_SMTP_URL` or the provider's
  API). The mail server only receives: it has no submission port, signs nothing and never delivers mail, and there is
  no setting for any of that. Its host name is no local domain, so the system accounts of the container receive
  nothing either.
- Caddy obtains the TLS certificate of the MX host. A small `mail-certs` container copies only that certificate into
  the mail server, which reloads it after every renewal, so the internet-facing container never sees Caddy's storage
  with the website's private key. Caddy also serves the MTA-STS policy.
- docker-mailserver and not Stalwart: Postfix is a long-standing internet-facing MX, the configuration is plain files
  that can be reviewed, certificates come from the existing Caddy, and nothing is downloaded at runtime. Stalwart's
  strengths (DKIM rotation, delivery webhooks, outbound routing) matter for sending, which stays with providers, and
  its 1.x line was released on 2026-10-26; a memory exhaustion that
  ["an unauthenticated sender over SMTP"](https://github.com/stalwartlabs/stalwart/security/advisories/GHSA-3v65-6jq9-v3hw)
  could trigger with one message was fixed on 2026-12-03.
- Rspamd stays off until docker-mailserver ships 4.2.0 or later: v17.0.0
  [pins 4.1.5](https://github.com/docker-mailserver/docker-mailserver/pull/4836), and
  ["rspamd before version 4.2.0 is bundling a vulnerable version of librdns"](https://github.com/Mailu/Mailu/security/advisories/GHSA-fwf7-h2fc-8cc9).

## Consequences

- Replies, the most sensitive incoming data, stay on our own server for about one poll interval, and no processor
  sees them. Receiving needs no IP reputation, no warm-up and no outbound port 25.
- One more internet-facing service to patch and to watch: port 25, the certificate, the queue, and the DMARC and TLS
  reports. docker-mailserver rewrites its configuration at start, so the container cannot run read-only; it runs with
  seven capabilities, without new privileges, without the env file and with only port 25 published.
- A first version could also relay the dispatcher's mail through the provider and sign it with our own DKIM keys. A
  review removed it before release: it put the provider credentials and every letter behind a TLS connection that
  Postfix did not verify, its two logins could send for each other, a letter counted as sent once our server had
  accepted it, and a rejection by the provider ended up unnoticed in the replies mailbox. Our providers sign with our
  domain anyway, so the hop bought nothing.
- Per client address, Postfix limits parallel connections, connections, messages and recipients per minute, and both
  mailboxes have quotas, so a flood cannot fill the disk that Postgres shares. Reports are deleted after 90 days.
- Sending from an own IP address can be reconsidered only with a person who runs mail operations as a main job, a
  clean network and a warm-up plan.
