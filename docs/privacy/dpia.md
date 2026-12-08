# Data protection impact assessment (Article 35 GDPR), draft

This is the assessment the [screening](dpia-screening.md) recommends for a public, hosted instance. It describes what
the software does as of this version; the operator completes the parts marked **Operator**, has their data protection
officer give advice (Art. 35(2)), signs it and reviews it at least once a year and before every change listed in
section 8. It is not legal advice.

## 1. Scope

- **Controller:** the operator of the instance (`TB_OPERATOR_NAME`). **Operator:** name, contact, DPO, date, version.
- **Processing assessed:** user accounts, the protection profile, the signed authorisation, requests to data brokers
  and their replies, the weekly summary, security logging, and the operator console. The public website without an
  account is covered by the record of processing (section 1 there) and adds no risk beyond hosting logs.
- **Why an assessment:** the service sends a person's identifying details to many independent controllers, may serve
  many people, and some of its users are likely to be at risk (people who want to be hard to find, for example after
  stalking or domestic violence). Two criteria of the EDPB guidelines on DPIAs (WP248 rev.01) apply at least: large
  scale for a public service, and data concerning vulnerable people. A German operator whose processing requires a
  DPIA must appoint a data protection officer regardless of headcount (section 38(1) sentence 2 BDSG).

## 2. Systematic description (Art. 35(7)(a))

**Purposes.** File erasure requests, objections to direct marketing and requests to name recipients with data
brokers on the person's behalf, follow them up, show the outcome, and repeat them at the interval the person chose.
Keep accounts secure. Nothing else: no advertising, analytics, profiling or training of models.

**People and data.**

| People | Data | Where it is kept |
| --- | --- | --- |
| Users | E-mail address, password hash, language, optional TOTP secret, recovery and session digests | Database; e-mail and TOTP secret encrypted with the person's data key |
| Users | Name, other names, country, California flag, optional date of birth, e-mail addresses, postal addresses, phone numbers, optional listing links and advertising IDs | Database, encrypted with the person's data key; country and California flag in clear for broker selection |
| Users | Signed authorisation (PDF with name, country, signing time, reference; no contact data) | Database, encrypted |
| Users | Letters and replies, case states and dates, broker ids, sender and recipient domains | Texts encrypted; metadata in clear |
| Users | Consents and their times: terms version, age confirmation, optional details, use of the login address, third-country requests | Database |
| Broker staff and people named in replies | Names, roles and contact details in their replies | Encrypted reply texts |
| Everyone who uses the API | Keyed hashes of IP and e-mail addresses in rate-limit windows; security log without content | Database |

Special categories (Art. 9) are not asked for. They may appear in a broker's reply, for example interest segments.

**Recipients.** Data brokers in the catalog that concern the person's country, each receiving only the details it
needs (section 3). Processors: hosting, the mail provider that sends letters and account mail, the backup provider,
and the inbound provider unless the own receive-only mail server is used. Operators see replies the rules could not
sort, and every view is logged.

**Flow.** The person enters their details once and signs the authorisation. The engine plans one case per broker,
writes the letter, and the dispatcher sends it through the mail provider with a reply address unique to the request.
Replies arrive at the operator's mail server or the inbound provider, are stored encrypted and sorted by fixed text
rules; unclear replies go to an operator. Deadlines trigger one reminder, then the case counts as unresponsive. Each
round repeats after the chosen interval; a refusal is repeated only when the person asks for it.

**Technology.** Per-person data keys (AES-256-GCM) wrapped by master keys that only the vault service holds; keyed
HMAC indexes for lookups; services in containers; a Postgres job queue; fixed rules and an anonymised structural
template cache for replies, plus an optional stateless non-learning EU inference fallback (off by default, behind an
isolated proxy with two-wall PII redaction and per-account opt-out).

**Retention.** As in [retention.md](retention.md): letters 400 days, replies 180 days, unassigned mail 30 days,
unconfirmed sign-ups 7 days, unconfirmed addresses 30 days, security log 12 months by default, account mail content
until the provider accepted it, everything else until the account is deleted, with the data key destroyed at once.

## 3. Necessity and proportionality (Art. 35(7)(b))

- **Lawful basis.** Contract and authorisation (Art. 6(1)(b)) for accounts, profile, requests and replies. Explicit
  consent (Art. 49(1)(a)) for requests to brokers in countries without an adequacy decision; the United States count
  as such because the catalog does not record which brokers are on the Data Privacy Framework List. Legitimate
  interests (Art. 6(1)(f)) for security logs and for the data of broker staff in replies. Records of consents are kept
  with their times (Art. 7(1)).
- **Minimisation (Art. 5(1)(c), Art. 25(2)).** Each broker receives what it states it needs to find the person. Details
  it lists as helpful, the date of birth among them, go out only for kinds the person switched on. The login address is
  used only if the person allows it. Credit bureaus are written to only if the person switches them on, because a
  deletion there can affect credit reports. Only confirmed e-mail addresses appear in requests. The authorisation
  contains no contact data. Job payloads carry ids only, and logs redact personal fields.
- **Accuracy.** E-mail addresses are confirmed by code. The person can change or remove every detail at any time.
- **Storage limitation.** Sweeps delete on the periods above; backups exclude the keystore so that a deleted account
  becomes unreadable once the short-lived key backups expire.
- **Transparency.** The privacy notice explains every step, the broker list per country and the third-country rule;
  it includes a section for the people named in replies (Art. 14(5)(b)).
- **Rights.** Export of all data (Art. 15, 20), editing (Art. 16), deletion at once (Art. 17), pausing and revoking
  the authorisation (Art. 18, 21), withdrawing each consent in the settings with effect for the future.
- **Processors.** **Operator:** conclude data processing agreements (Art. 28) with hosting, mail, inbound and backup
  providers; prefer providers that process in the EEA; list them in the privacy notice (`TB_*_PROVIDER`).

## 4. Risks to people (Art. 35(7)(c))

Likelihood and severity before the measures, then the residual level after them. Scale: low, medium, high.

| Risk | Effect on people | Before | Measures (section 5) | Residual |
| --- | --- | --- | --- | --- |
| R1 Database or backup leak | Identity details, addresses and the list of brokers exposed; stalking, fraud | high | M1, M2, M3, M11 | low; medium if master keys leak together with the database |
| R2 Request sent to the wrong recipient (stale or lookalike broker address) | Identity details disclosed to an unknown party | medium | M4, M5 | low |
| R3 More disclosed to a broker than it needs | Brokers learn new details and can link records | high | M6, M7 | low; a broker that did not know the person learns that they exist, which the person accepts with each round |
| R4 Requests filed in someone else's name | Disclosure of another person's details, unwanted deletion | medium | M8, M9, M17 | medium: postal addresses and phone numbers cannot be checked |
| R5 Requests to brokers outside the EEA | Access by foreign authorities, weaker enforcement | high | M10 | accepted by the person through explicit consent; low for those who do not consent |
| R6 A reply is sorted wrongly | The person believes data is deleted when it is not, or misses a refusal | medium | M12, M13 | low |
| R7 Staff read more than they need | Loss of confidentiality | medium | M14 | low |
| R8 Account takeover | Profile read, changed or exported; requests revoked | medium | M15 | low with TOTP; medium without |
| R9 Forged replies or interception of mail | Wrong outcomes, disclosure of reply contents | medium | M16, M5 | low |
| R10 Data kept longer than promised | Breach of the storage promise | medium | M11, M18 | low |
| R11 Special categories in replies | Sensitive inferences stored | low | M1, M18 | low |
| R12 Loss of availability or data | Requests not sent, history lost | medium | M19 | low |
| R13 The authorisation is not valid under the RDG | Requests could be ineffective; the person loses time | medium | M20 | depends on the legal opinion (see the operator's open questions) |
| R14 Prompt injection, wrong model label, or residual data sent to optional EU inference | Wrong case status or residual personal text exposed during fallback sorting | medium | M21, M22, M13 | low; zero exposure for accounts that switch off AI sorting |

## 5. Measures (Art. 35(7)(d))

| Id | Measure | Where |
| --- | --- | --- |
| M1 | Envelope encryption with per-person data keys; master keys only in the vault service, never in the database | `packages/security`, `services/vault` |
| M2 | Keyed HMAC indexes instead of clear e-mail addresses; no raw IP addresses stored | `packages/platform/src/accounts.ts`, `apps/api/src/security.ts` |
| M3 | Crypto-shredding on deletion; data backups without the keystore, short-lived key backups | `DELETE /api/account`, [self-hosting](../self-hosting.md#backups-and-restores) |
| M4 | Every catalog entry with sources and a verification state; unverified e-mail entries are skipped in production | `packages/catalog` |
| M5 | Daily MX and page checks that pause dead routes; bounces recognised; replies from other domains are not acted on automatically | `services/catalog-monitor`, `apps/inbound`, `apps/engine/src/replies.ts` |
| M6 | Per-broker data minimisation with opt-in for helpful details; birth date and login address only with consent | `packages/core/src/planning.ts` |
| M7 | Authorisation without contact data; requests only with confirmed e-mail addresses | `packages/documents`, `planRequests` |
| M8 | E-mail confirmation by code; typed signature that must match the profile name | `apps/api/src/routes` |
| M9 | Rate limits on sign-up, sign-in, codes and resets; enumeration-resistant answers | `apps/api/src/security.ts` |
| M10 | Third-country requests off by default; explicit consent with the country list and risks; withdrawal cancels pending cases | settings, `apps/engine/src/planning.ts` |
| M11 | Retention sweeps with tests | `apps/engine/src/maintenance.ts` |
| M12 | Conservative fixed rules; anything unclear or contradictory goes to staff; quoted copies of our letter are ignored | `packages/core/src/classifier.ts` |
| M13 | The person sees every reply in full and can ask for a human check; refusals are never repeated on their own | dashboard |
| M14 | Operator role, least privilege, a log entry for every case view | `apps/api/src/routes/admin.ts` |
| M15 | scrypt password hashes, optional TOTP, `HttpOnly` `__Host-` cookies, sessions 14 days idle and 30 days absolute, password confirmation for export, deletion and disabling 2FA | `apps/api` |
| M16 | One reply address per request; receive-only mail server with TLS and MTA-STS; no relay | `deploy/mail` |
| M17 | Abuse reports to the operator address; accounts that file for others are closed (**Operator:** process) | terms, support |
| M18 | Reply texts deleted after 180 days; unassigned mail after 30 days | `apps/engine/src/maintenance.ts` |
| M19 | Replicated stateless services, job leases, daily backups with restore tests | `compose.yaml`, operator |
| M20 | Public sign-up stays closed (`TB_PUBLIC_SIGNUP`) until a written opinion on the RDG exists | `apps/api/src/routes/auth.ts` |
| M21 | Optional LLM fallback (`TB_LLM_MODE`) runs behind an isolated egress-only `classifier-proxy` (no DB, no vault, no `.env`), with two-wall deterministic PII redaction, EU zero-retention inference (Hetzner Inference), verbatim evidence-quote verification, prompt-injection rejection, asymmetric confidence thresholds, and per-account opt-out | `packages/core/src/redact.ts`, `packages/core/src/llm-classifier.ts`, `apps/engine/src/classifier-proxy.ts`, `apps/engine/src/replies.ts` |
| M22 | Anonymised structural template cache (`broker_template_cache`) stores only SHA-256 hashes of redacted macro structures per broker domain, zero plaintext or user identifiers | `packages/db/src/schema.ts`, `apps/engine/src/replies.ts` |

## 6. Result

With the measures in place, no risk remains high. R4 and R13 remain medium and are documented; R5 rests on the
person's explicit consent. A prior consultation of the supervisory authority (Art. 36) is therefore not required,
provided the operator confirms sections 3 and 5. **Operator:** confirm or record a different result.

## 7. Advice and views

- **Data protection officer (Art. 35(2)):** **Operator:** advice and date.
- **Views of the people concerned (Art. 35(9)):** **Operator:** for example feedback from a test group or a consumer
  organisation, or why it was not sought.

## 8. Review triggers

Review this assessment at least once a year and before any of these changes: paid plans, filing forms or letters
by staff, a learning model for replies, new processors or a processor outside the EEA, new countries or brokers
outside the EEA, sharing data with anyone other than brokers and processors, or a breach.
