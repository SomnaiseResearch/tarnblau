---
title: Privacy notice
description: This notice explains how we process personal data on this website, in your account and when we send requests to data brokers on your behalf.
updated: 2026-12-06
---

## 1. Who is responsible

The controller for the processing described in this notice is:

{{operator.name}}\
{{operator.address}}\
E-mail: {{operator.email}}

You can find further details about us in our [imprint](/en/imprint).

<!-- if operator.dpo -->
Data protection officer: {{operator.dpo}}

[Operator: Remove the data protection officer line if you have not appointed one, and check whether you are required to appoint one (Art. 37 GDPR, Section 38 BDSG).]
<!-- endif -->

This notice applies to the {{brand}} service at {{origin}}. {{brand}} is free software under the Apache License 2.0. Anyone who runs their own instance is the controller for that instance and must adapt this notice.

## 2. In short

- We process your data to send data protection requests to data brokers on your behalf and to keep the service secure.
- This website has no analytics, no tracking and no advertising, and we do not sell your data.
- Your profile, your authorisation and the replies from data brokers are stored encrypted with a key that belongs to you alone.
- You can export or delete all your data at any time.

## 3. Visiting the website

This website uses no analytics, no tracking, no advertising and no third-party scripts or fonts. We host the fonts ourselves.

**Session cookie.** The only cookie is the session cookie that we set after you sign in. It keeps you signed in and is marked HttpOnly, so scripts on the page cannot read it. It holds a session token, of which we keep only a digest. Storing and reading this cookie is strictly necessary to provide the service you request, so it does not require your consent (Section 25(2) No. 2 TDDDG). The related processing is based on Art. 6(1)(b) GDPR.

**Access logs.** When you visit the website, your browser sends technical data such as your IP address, the page requested, the time and your browser's user agent. Our reverse proxy or our hosting provider may record this data in access logs. [Operator: Check which data your reverse proxy and your hosting provider log, and adjust this list.] These logs are used only to run the service securely and to detect and stop attacks. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is a secure and stable service. The application itself does not store IP addresses.

## 4. Your account

To provide your account, we process:

- your e-mail address, stored encrypted, together with a keyed hash that we use to find your account when you sign in;
- your password, stored only as a scrypt hash and never in readable form;
- your language setting;
- if you turn on two-factor authentication: the secret for your authenticator app (TOTP), stored encrypted, and your recovery codes, stored only as hashes;
- your sessions: a digest of the session token, a shortened version of your browser's user agent, and when the session started and was last used. A session ends after 14 days without use and after 30 days at the latest;
- one-time codes that we send you by e-mail, for example to confirm an e-mail address. We store them only as hashes, and they expire after 15 minutes;
- a security log of events in your account, without the content of your data.

The legal basis is Art. 6(1)(b) GDPR, because we need this data to provide your account. For the security log, it is Art. 6(1)(f) GDPR (see section 11).

You are not obliged to provide this data, but without an e-mail address and a password we cannot create an account.

## 5. Your profile

Your profile holds the details that data brokers need to find you. You enter them once, and we use them for all your requests:

- your full name and, optionally, alternate names such as former names;
- your country of residence;
- optionally, your date of birth;
- e-mail addresses, each confirmed with a code before we use it;
- postal addresses;
- phone numbers;
- optionally, links to listings that show your data;
- optionally, the advertising IDs of your mobile devices.

All profile data is encrypted with a data key that belongs to you alone (envelope encryption with AES-256-GCM). This data key is itself encrypted with a master key that is not stored in the database.

We use your profile to prepare and send your requests. Each data broker receives only the details it needs to find you (see section 7). The legal basis is Art. 6(1)(b) GDPR.

We do not ask for special categories of personal data (Art. 9 GDPR), such as health data.

You are not obliged to provide these details, but without them we cannot send requests. Optional details can be left empty.

## 6. The authorisation

So that we can act on your behalf, you sign an authorisation by typing your full name. We store:

- the signed authorisation as an encrypted PDF. It contains your name, your country, the time of signing and a reference, but no contact details;
- the name you typed, the time of signing and the version of the authorisation text;
- a SHA-256 hash of the document, which shows whether it has been changed.

Each data broker receives the PDF with the request, as proof that we act on your behalf. The legal basis is Art. 6(1)(b) GDPR. Signing is voluntary, but without the authorisation we cannot send requests.

You can revoke the authorisation at any time in the settings of your account. We then send no new requests. Requests that have already been sent cannot be recalled.

## 7. Requests to data brokers

Based on your authorisation, we send the following to the data brokers in our catalog that concern your country of residence:

- a request for erasure (Art. 17 GDPR);
- an objection to the use of your data for direct marketing (Art. 21 GDPR);
- a request to name the recipients to whom your data has been disclosed (Art. 19 GDPR).

Each broker receives only the details from your profile that it needs to find you, plus the authorisation PDF. We send the requests by e-mail. Each letter has its own reply address, so that replies are assigned to the right case.

If a broker does not reply within the statutory deadline (generally one month, Art. 12(3) GDPR), we send a reminder. We repeat the requests every 2, 3 or 6 months, as you choose.

Data brokers are separate controllers. They decide for themselves how they process your data and how they handle your request, and their own privacy notices apply.

The legal basis is Art. 6(1)(b) GDPR.

## 8. Replies from data brokers

We receive the replies, store them encrypted and sort them automatically by fixed rules, for example as a confirmed erasure, a refusal or a request for an identity check. If a reply is unclear, a member of our team reads it and decides on the next step. Every such access is logged.

Replies can contain further personal data that a broker holds about you, for example which data it stored or to whom it disclosed it. The broker is the source of this data. If a reply contains special categories of personal data, we process them only to handle your case. [Operator: Confirm the legal basis for processing such data, for example Art. 9(2)(f) GDPR.]

The legal basis is Art. 6(1)(b) GDPR for handling the replies and Art. 6(1)(f) GDPR for logging access by our team (see section 11).

## 9. E-mails from us

We send you the e-mails that the service needs, such as one-time codes and notices. We delete them from our system right after delivery. The legal basis is Art. 6(1)(b) GDPR.

## 10. When you contact us

If you write to us, for example at {{operator.email}}, we process your e-mail address, the content of your message and any other data you include, in order to answer you. The legal basis is Art. 6(1)(b) GDPR if your message concerns your account or the service, and Art. 6(1)(f) GDPR otherwise; our legitimate interest is to answer your message.

## 11. Security and abuse prevention

- **Rate limiting.** To protect the service against abuse, such as automated mass requests, the application limits repeated requests from the same IP address within a time window. It does not store the IP address, only a keyed hash of it, and deletes these entries after one day.
- **Security log.** The security log of your account (see section 4) helps us protect your account and detect and investigate misuse.
- **Access by our team.** Every time a member of our team opens a reply, this is logged.
- **Encryption.** Your profile, your authorisation and the replies are encrypted with your own data key. Passwords, recovery codes, one-time codes and session tokens are stored only as hashes or digests.

The legal basis for rate limiting, the security log and the logging of team access is Art. 6(1)(f) GDPR. Our legitimate interests are a secure and available service and the prevention and investigation of misuse.

## 12. Recipients

- **Hosting provider:** {{hosting.provider}} hosts the application and its database on our behalf.
- **E-mail delivery provider:** {{mail.provider}} delivers our e-mails on our behalf.
- **Data brokers** receive the requests described in section 7.

The hosting provider and the e-mail delivery provider act as our processors (Art. 28 GDPR) and process data only on our instructions. [Operator: Verify that you have a data processing agreement under Art. 28 GDPR with both providers. Check how long your e-mail provider keeps messages and delivery logs, and add whether it also receives incoming e-mails such as broker replies.]

We do not sell your data and do not use it for advertising.

## 13. Transfers to third countries

Apart from requests to data brokers, the application itself does not transfer personal data to countries outside the European Union (EU) and the European Economic Area (EEA). Whether data is processed outside the EU/EEA depends on the hosting and e-mail providers we use. [Operator: State where your hosting provider and your e-mail provider process data. If this happens outside the EU/EEA, name the adequacy decision or the appropriate safeguards, for example standard contractual clauses under Art. 46(2)(c) GDPR, and how users can obtain a copy.]

If a data broker that concerns your country is based outside the EU/EEA, your request and the details it contains are transferred to that country. [Operator: Check whether the catalog contains such brokers and name the legal basis for these transfers, for example an adequacy decision or Art. 49(1)(b) GDPR.]

## 14. How long we keep data

- Rate-limit entries: one day.
- Expired sessions and one-time codes: deleted promptly.
- Account e-mails with codes and notices: deleted right after delivery.
- Texts of the letters we send: removed 400 days after creation.
- Texts of replies: removed 180 days after receipt.
- Dates, statuses and hashes of letters and replies: kept as the history of your case for as long as your account exists.
- Incoming e-mails that cannot be assigned to a case: deleted after 30 days.
- Access logs of the reverse proxy or hosting provider: [Operator: Add the retention period.]
- Messages you send us: [Operator: Add the retention period.]
- All other account and profile data, including the authorisation and the security log: for as long as your account exists.

When you delete your account, we delete all account and profile data and destroy your data key immediately. Any remaining encrypted copies can then no longer be read. Requests that have already been sent stay with the recipients, who must handle them under the law.

[Operator: Check whether statutory retention obligations, for example under commercial or tax law, apply to any of this data, and add them here.]

## 15. Legal bases at a glance

- **Art. 6(1)(b) GDPR:** everything needed to provide the service you asked for, including your account, your profile, the authorisation, the requests and the replies.
- **Art. 6(1)(c) GDPR:** processing that a legal obligation requires, for example answering requests under data protection law.
- **Art. 6(1)(f) GDPR:** access logs, rate limiting, the security log, the logging of team access and messages that do not concern your account. Our legitimate interests are a secure and available service, the prevention and investigation of misuse, and answering messages.

## 16. Your rights

You have the following rights:

- **Access** (Art. 15 GDPR): you can export all your data as a JSON file in your account at any time.
- **Rectification** (Art. 16 GDPR): you can correct your details in your account.
- **Erasure** (Art. 17 GDPR): you can delete your account at any time.
- **Restriction of processing** (Art. 18 GDPR).
- **Data portability** (Art. 20 GDPR): the JSON export also serves this purpose.
- **Objection** (Art. 21 GDPR): see below.
- **Revoking the authorisation** at any time, which stops new requests.

To exercise your rights, write to {{operator.email}}.

### Right to object

Where we process your data based on Art. 6(1)(f) GDPR, you can object at any time on grounds relating to your particular situation. We will then stop the processing unless we can demonstrate compelling legitimate grounds that override your interests, rights and freedoms, or the processing serves to establish, exercise or defend legal claims.

### Right to lodge a complaint

You can lodge a complaint with a data protection supervisory authority, in particular in the EU member state of your habitual residence, your place of work or the place of the alleged infringement (Art. 77 GDPR). [Operator: Name the supervisory authority that is competent for you, for example the data protection authority of the German federal state where you are based.]

## 17. No automated decisions

We do not use automated decision-making, including profiling, within the meaning of Art. 22 GDPR. The automatic sorting of broker replies only assigns each reply to a category so that your case can move on. It makes no decision about you that has legal effects on you or affects you in a similarly significant way. Unclear replies are checked by a person.

## 18. Changes to this notice

We update this notice when the service or the law changes. The current version is always available on this page.
