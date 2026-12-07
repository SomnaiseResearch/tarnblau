# Record of processing activities (Article 30 GDPR), template

Controller: `FM_OPERATOR_NAME`, `FM_OPERATOR_ADDRESS`, contact `FM_OPERATOR_EMAIL`, DPO `FM_OPERATOR_DPO` if appointed.

## 1. Website

- **Purpose:** provide the public website.
- **Data subjects:** visitors. **Data:** technical connection data in reverse proxy or hosting logs (IP address, time,
  path, user agent); the application stores none of it.
- **Legal basis:** Art. 6(1)(f) GDPR (secure operation).
- **Recipients:** hosting provider. **Retention:** per proxy configuration (recommendation: 7 days or less).

## 2. User accounts

- **Purpose:** sign-in and account security.
- **Data:** e-mail address (encrypted plus blind index), password hash, language, optional TOTP secret (encrypted),
  recovery code digests, session digests with shortened user agent, one-time code digests, security log entries.
- **Legal basis:** Art. 6(1)(b) GDPR; security log Art. 6(1)(f).
- **Recipients:** hosting provider; mail provider for account e-mails.
- **Retention:** until account deletion; sessions 14 days idle and 30 days absolute; codes 15 minutes; account e-mail
  content deleted right after delivery.

## 3. Protection profile and authorisation

- **Purpose:** prepare and file data protection requests on the user's behalf.
- **Data:** full name, alternate names, country, optional date of birth, e-mail addresses, postal addresses, phone
  numbers, optional listing links and advertising IDs; signed authorisation (PDF, name, time, version, hash).
- **Legal basis:** Art. 6(1)(b) GDPR (contract and authorisation).
- **Recipients:** data brokers (only the identifiers each needs, plus the authorisation PDF); mail provider.
- **Third countries:** brokers or providers outside the EEA, if any; document the transfer mechanism.
- **Retention:** until account deletion or until the user removes an entry.

## 4. Requests and replies

- **Purpose:** send erasure requests and objections, follow up, and document the outcome.
- **Data:** letters and replies (encrypted), case states, dates, provider ids, classification results.
- **Legal basis:** Art. 6(1)(b) GDPR.
- **Recipients:** data brokers; operators for undecided replies (access logged). Replies arrive at the mail provider,
  or with the profile `mail` on the operator's own server, which deletes them once they are stored.
- **Retention:** letter texts 400 days, reply texts 180 days after creation; metadata until account deletion.

## 5. Support

- **Purpose:** answer questions. **Data:** what the user writes. **Legal basis:** Art. 6(1)(b) or (f) GDPR.
- **Retention:** set by the operator (recommendation: 6 months after the case is closed).

## 6. Security and abuse prevention

- **Purpose:** protect accounts and the service. **Data:** keyed hashes of IP and e-mail addresses in rate-limit
  windows; audit log of account and operator events without content.
- **Legal basis:** Art. 6(1)(f) GDPR. **Retention:** rate-limit windows one day; audit log until account deletion.
