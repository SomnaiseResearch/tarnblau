# Record of processing activities (Article 30 GDPR), template

Controller: `TB_OPERATOR_NAME`, `TB_OPERATOR_ADDRESS`, contact `TB_OPERATOR_EMAIL`, DPO `TB_OPERATOR_DPO` if appointed.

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
- **Retention:** until account deletion; unconfirmed sign-ups 7 days; sessions 14 days idle and 30 days absolute;
  codes one day after they expire; account e-mail content until the mail provider accepted it (see
  [retention.md](retention.md)).

## 3. Protection profile and authorisation

- **Purpose:** prepare and file data protection requests on the user's behalf.
- **Data:** full name, alternate names, country, optional date of birth, e-mail addresses, postal addresses, phone
  numbers, optional listing links and advertising IDs; signed authorisation (PDF, name, time, version, hash); the
  consents for optional details, the login address and third-country requests, with their times.
- **Legal basis:** Art. 6(1)(b) GDPR (contract and authorisation); requests to brokers in countries without an
  adequacy decision only with explicit consent (Art. 49(1)(a) GDPR).
- **Recipients:** data brokers (only the identifiers each needs, plus helpful ones the person switched on, and the
  authorisation PDF); mail provider.
- **Third countries:** brokers outside the EEA as in section 8; providers outside the EEA need their own mechanism.
- **Retention:** until account deletion or until the user removes an entry.

## 4. Requests and replies

- **Purpose:** send erasure requests and objections, follow up, and document the outcome.
- **Data:** letters and replies (encrypted), case states, dates, provider ids, classification results.
- **Legal basis:** Art. 6(1)(b) GDPR.
- **Recipients:** data brokers; operators for undecided replies (access logged); when enabled (`TB_LLM_MODE`), an EU
  zero-retention inference processor (`TB_AI_PROVIDER`) receives only PII-redacted text for unclear replies of accounts
  that have not opted out. Replies arrive at the mail provider, or with the profile `mail` on the operator's own
  server, which deletes them once they are stored.
- **Retention:** letter texts 400 days after they were written, reply texts 180 days after receipt; unassigned mail
  30 days; metadata until account deletion.

## 5. Support

- **Purpose:** answer questions. **Data:** what the user writes. **Legal basis:** Art. 6(1)(b) or (f) GDPR.
- **Retention:** set by the operator (recommendation: 6 months after the case is closed).

## 6. Security and abuse prevention

- **Purpose:** protect accounts and the service. **Data:** keyed hashes of IP and e-mail addresses in rate-limit
  windows; audit log of account and operator events without content.
- **Legal basis:** Art. 6(1)(f) GDPR. **Retention:** rate-limit windows one day; security log entries the number of
  months set in the privacy notice (see [retention.md](retention.md)).

## 7. Decisions to record

- **Free plan.** Data of users on the free plan is processed only to provide the service and to meet legal
  requirements, not for advertising, analytics or other purposes (relevant for Section 312(1a) sentence 2 BGB).
- **Data protection officer.** Whether a data protection officer is appointed and why (Art. 37 GDPR, Section 38 BDSG),
  including the outcome of the [DPIA screening](dpia-screening.md) and the [DPIA](dpia.md). A German operator whose
  processing requires a DPIA must appoint one regardless of headcount (Section 38(1) sentence 2 BDSG).
- **Broker staff and other people named in replies (Art. 6(1)(f) GDPR).** Interest: exercising and documenting the
  users' data protection rights. Necessity: the replies are needed to show users the outcome and to follow up.
  Balancing: the data comes from the broker's own business correspondence, is used only for the case, is stored
  encrypted, and reply texts are deleted after 180 days, unassigned mail after 30 days. Information: the public
  section of the privacy notice for these people (Art. 14(5)(b) GDPR). To be confirmed with legal advice.
- **Automatic sorting of replies (Art. 22 GDPR).** Fixed text rules and an anonymised structural template cache sort
  replies primarily. When optional EU inference (`TB_LLM_MODE`) is enabled and the account has not opted out, unclear
  replies are stripped of profile details, references, URLs and generic identifiers before a stateless, non-learning
  open-weights model pre-classifies them under zero data retention and strict evidence-quote verification. The sorting
  does not evaluate the person and has no legal effect on them; unclear replies go to staff, and users can disable AI
  sorting or ask for a human check at any time. To be confirmed with legal advice.

## 8. Transfers per broker country

| Country of the broker | Basis |
| --- | --- |
| United Kingdom | Adequacy decision (EU) 2021/1772, renewed by Implementing Decision (EU) 2025/2574 |
| Switzerland | Adequacy decision 2000/518/EC |
| Canada | Adequacy decision 2002/2/EC, for brokers subject to PIPEDA |
| Israel | Adequacy decision 2011/61/EU |
| United States | Adequacy decision (EU) 2023/1795 covers only organisations on the Data Privacy Framework List. The catalog does not record that, so the software treats every US broker like the next row |
| All other countries, and brokers whose country is not recorded | No adequacy decision and no safeguards: the software sends only after the user's explicit consent with information about the risks (Art. 49(1)(a) GDPR, settings and onboarding), leaves these brokers out without it, and cancels pending cases when the consent is withdrawn; to be confirmed with legal advice |

The catalog records the seat of a broker for the EU and EEA countries, the United Kingdom, Switzerland, the United
States and Canada; every other country is stored as "other" and treated as a country without an adequacy decision,
even where one exists (for example Japan or New Zealand). Requests to brokers count as transfers in every repeat
round. `transferBasis` in `packages/catalog/src/index.ts` implements this table.
