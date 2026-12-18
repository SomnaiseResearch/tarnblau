---
title: Privacy notice
description: This notice explains how we process personal data on this website, in your account and when we transmit your requests to data brokers in your name.
updated: 2026-12-09
---

## 1. Who is responsible

The controller for the processing described in this notice is:

{{operator.name}}\
{{operator.address}}\
E-mail: {{operator.email}}

You can find further details about us in our [imprint](/en/imprint).

<!-- if operator.dpo -->
Data protection officer: {{operator.dpo}}. You can contact our data protection officer directly with any question about your data.
<!-- endif -->

<!-- if operator.ukRepresentative -->
Representative in the United Kingdom (Art. 27 UK GDPR): {{operator.ukRepresentative}}
<!-- endif -->

<!-- if operator.chRepresentative -->
Representative in Switzerland (Art. 14 FADP): {{operator.chRepresentative}}
<!-- endif -->

This notice applies to the {{brand}} service at {{origin}}. {{brand}} is free software under the Apache License 2.0. Anyone who runs their own instance is the controller for that instance and must adapt this notice.

## 2. In short

- We process your data to transmit your own data protection requests to data brokers in your name and to keep the service secure.
- This website has no analytics, no tracking and no advertising, and we do not sell your data.
- Your profile, your authorisation and the replies from data brokers are encrypted with a data key that is used only for your account. A few details stay readable so that the service can work, for example your country and which brokers your cases concern (see section 11).
- You can export your data and delete your account at any time.

## 3. Visiting the website

This website uses no analytics, no tracking, no advertising and no third-party scripts or fonts. We host the fonts ourselves.

**Session cookie.** The only cookie is the session cookie that we set when you sign in. While your second factor is pending, it is valid for at most 10 minutes; after that, for 14 days after its last use and for 30 days at most. It is marked HttpOnly, so scripts on the page cannot read it. It holds a session token, of which we keep only a digest. Storing and reading it is strictly necessary to provide the sign-in to your account that you explicitly requested, so it does not require your consent (Section 25(2) No. 2 TDDDG). The related processing is based on Art. 6(1)(b) GDPR.

**Access logs.** When you visit the website, your browser sends technical data such as your IP address, the page requested, the time and your browser's user agent. Our reverse proxy or our hosting provider may record this data in access logs. These logs are used only to run the service securely and to detect and stop attacks. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is a secure and stable service. The application itself does not store IP addresses.

## 4. Your account

To provide your account, we process:

- your e-mail address, stored encrypted, together with a keyed hash that we use to find your account when you sign in. If you agree during setup, we also use this address in requests to brokers that need an e-mail address (see sections 5 and 7);
- your password, stored only as a scrypt hash and never in readable form;
- your language setting;
- if you turn on two-factor authentication: the secret for your authenticator app (TOTP), stored encrypted, and your recovery codes, stored only as hashes;
- your sessions: a digest of the session token, a shortened version of your browser's user agent, and when the session started and was last used. A session ends 14 days after its last use and 30 days after sign-in at the latest;
- one-time codes that we send you by e-mail, for example to confirm an e-mail address. We store them only as hashes, and they expire after 15 minutes;
- a security log of events in your account, without the content of your data.

The legal basis is Art. 6(1)(b) GDPR, because we need this data to provide your account. For the security log, it is Art. 6(1)(f) GDPR (see section 11).

You are not obliged to provide this data, but without an e-mail address and a password we cannot create an account.

**Invitations.** While sign-up is closed, we can invite people. For this we store the invited person's e-mail address encrypted, together with a check value formed with a secret key, so that only this address can sign up. We receive the address from you or from someone who wants to invite you. We give you the sign-up link in person; this service sends no invitations by e-mail. The legal basis is Art. 6(1)(f) GDPR; our legitimate interest is to open the service to invited people first.

## 5. Your profile

Your profile holds the details that data brokers need to find you. You enter them once, and we use them for all your requests:

- your full name and, optionally, other names such as a former name, which we name in your requests;
- your country of residence;
- optionally, your date of birth;
- e-mail addresses, each confirmed with a code before we use it;
- postal addresses;
- phone numbers;
- optionally, links to listings that show your data;
- optionally, the advertising IDs of your mobile devices.

Your name, your date of birth and your contact details are encrypted with a data key that is used only for your account (envelope encryption with AES-256-GCM). Our key service holds this data key and protects it with a master key that is not stored in the database. Your country of residence and whether you live in California are stored unencrypted, because we use them to select the brokers.

We use your profile to prepare and send your requests. Each data broker receives the details it states it needs to find you. Other details that a broker says help it find you go to that broker only if you allow this during setup (see section 7). The legal basis is Art. 6(1)(b) GDPR.

We do not ask for special categories of personal data (Art. 9 GDPR), such as health data.

You are not obliged to provide these details, but without them we cannot send requests. Optional details can be left empty.

## 6. Confirmation and authorisation

Your requests are your own declarations; we transmit them unchanged in your name and receive the replies for you. For this you sign a confirmation and authorisation once: with your own signature drawn on screen and your full name. If you cannot draw on screen, you sign by typing your name; the document records how it was signed. We store:

- the signed document as an encrypted PDF. It contains your name, your country of residence, your drawn signature, the time of signing, a reference and our details as the transmitter, but none of your contact details;
- the drawn signature as strokes, encrypted with your account's data key, the name you typed, how you signed, the time and the version of the text;
- a SHA-256 hash of the document, which shows whether it has been changed.

Each data broker receives the PDF with the request, as proof that the request comes from you. We do not analyse your signature biometrically; we store it only as an image of your signature. The legal basis is Art. 6(1)(b) GDPR. Signing is voluntary, but without it we cannot transmit requests.

You can revoke the authorisation at any time, in the settings of your account or by e-mail to {{operator.email}}. We then send no new requests, reminders or answers to questions, and we cancel letters that have not been sent yet. Requests that have already been sent cannot be recalled. Replies to them still reach us; we store and sort them as described in section 8 so that you can see the outcome. Your profile stays in your account until you delete it. If you only want a break, you can pause your requests in the settings instead: we then send nothing until you resume.

## 7. Requests to data brokers

Based on your confirmation and authorisation, we transmit your requests to the data brokers in our catalog that concern your country of residence. The requests are written in the first person and are the same for every user; we do not assess your case legally. What we send depends on where you live:

- in the EU and the EEA: a request for erasure (Art. 17 GDPR), an objection to the use of your data for direct marketing (Art. 21 GDPR) and a request to name the recipients of your data (Art. 19 GDPR);
- in the United Kingdom: the same requests under the UK GDPR;
- in Switzerland: a request for erasure and an objection under the Swiss Federal Act on Data Protection;
- in California: a request to delete your personal information and to stop selling or sharing it under the California Consumer Privacy Act (CCPA);
- elsewhere: a request to delete your data and to stop selling it or using it for marketing, which the broker handles under the law that applies to it.

Brokers established in the EU or the EEA always receive our requests under the GDPR, wherever you live, because it applies to them in any case. Likewise, brokers established in the United Kingdom receive requests under the UK GDPR, and brokers established in Switzerland under the Swiss Federal Act on Data Protection. If you live in the EU or the EEA, we also tell these brokers that the GDPR applies to them as well insofar as they offer goods or services to people in the EU or monitor their behaviour there.

We write to credit reference agencies only if you switch this on in your account. The same applies to sales contact databases, company information services and professional directories that hold data about people only in their working role. Each broker receives the details from your profile described in section 5, plus the authorisation PDF. We write in the broker's language where we have a letter in that language, otherwise in English. We send the requests by e-mail. Each letter has its own reply address, so that replies are assigned to the right case.

If a broker does not reply in time, we send a reminder: for requests under the GDPR and the UK GDPR after one month, or after the end of an extension the broker has told us about with reasons; under the Swiss Federal Act on Data Protection after 30 days; under the CCPA after 45 days, or after 90 days if the broker has told us about an extension; otherwise after 30 days. If a period ends on a weekend or a public holiday, we wait until the next working day is over as well. If a broker asks about your identity, the period starts again with our answer. We repeat the requests every 2, 3 or 6 months, as you choose.

<!-- if robot.none -->
Some brokers accept requests only through a form on their website or by post. We do not file requests with these brokers and open no case for you; the broker's page in our catalog shows where you can send a request yourself. If a broker answers our request by asking for its form or for the original authorisation on paper, we answer it once with a standard letter; after that, the deadline and the reminder take their course, and the request goes out again in the next round.
<!-- endif -->
<!-- if robot.filing -->
Some brokers accept requests only through a form on their website, and others answer our request by asking for their form. For some of these forms we have a form robot. Where your authorisation allows it (from the version of 9 December 2026), it fills in the form without any further step with the details from your profile that the broker states it needs or that you allowed for brokers (section 5), adds your request in the first person and files it in your name. Where a form asks for a confirmation, it confirms only what your authorisation covers: that we act with your authorisation, that your details are accurate, and that the privacy notice the form refers to has been taken note of. It does not fill in forms that ask for any other statement or a question only you can answer. It creates no accounts, accepts no terms and uploads no documents; if the form asks for a captcha or the website excludes automated access in its robots.txt, it stops, and the request goes out again in the next round. It loads only the broker's pages, without third-party advertising or analytics services, and runs on our server without access to our database. We keep what it entered and the website's answer as evidence, encrypted like your letters. If the form asks for your own e-mail address, the broker answers you directly; we use such forms only where the website itself confirms the removal. The legal basis is Art. 6(1)(b) GDPR. For brokers whose form the robot cannot fill in, or that accept only letters, we open no case for you; the broker's page in our catalog shows where you can send a request yourself.
<!-- endif -->

<!-- if assisted.filing -->
Where a broker that accepts requests only through a form or by post also accepts authorised agents, a member of our team enters the details from your profile that the broker needs into its form, or puts them in a letter, and submits the request in your name as your agent, together with the authorisation where possible. We never submit a form as if we were you. The broker, and any service provider that runs its form, receives these details, and the broker's own privacy notice applies. Every time a team member opens your details for this purpose, it is logged. If a broker insists on something only you can provide, for example a copy of an identity document or a photo, we tell you, and you decide whether to give it to the broker yourself. We do not store identity documents.
<!-- endif -->

If you live in California and a broker treats us as your authorized agent under the CCPA, the following applies. We use your personal information only to make and follow up your requests, to verify them and to prevent fraud, and we protect it with the measures described in section 11.

<!-- if drop -->
If you live in California, you can also ask all data brokers registered in California to delete your data with one request through the state's Delete Request and Opt-out Platform (DROP). You verify your residency there yourself. If you name us as your authorized agent in your DROP account, we help you with the request and check its status.
<!-- endif -->

Data brokers are separate controllers. They decide for themselves how they process your data and how they handle your request, and their own privacy notices apply.

The legal basis is Art. 6(1)(b) GDPR.

## 8. Replies from data brokers

We receive the replies, store them encrypted and sort them automatically (see section 17). Every reply leads to the next step automatically; nobody on our team has to read replies for this. If a member of our team does open a reply, for example to fix an error, this is logged.

Replies can contain further personal data that a broker holds about you, for example which data it stored or to whom it disclosed it. The broker is the source of this data. If a reply contains special categories of personal data, for example health data, we process them only as part of that reply, to handle your request and document its outcome, and we delete them with the reply text after 180 days. The legal basis is Art. 9(2)(f) GDPR, because the processing is necessary to exercise your legal claims against the broker out of court. Replies can also name other people, for example the broker's staff; see section 19.

The legal basis is Art. 6(1)(b) GDPR for handling the replies and Art. 6(1)(f) GDPR for logging access by our team (see section 11).

## 9. E-mails from us

We send you the e-mails the service needs: confirmation codes and notices about your requests (Art. 6(1)(b) GDPR); security notices, for example after a password change or when someone tries to create an account with your address (Art. 6(1)(f) GDPR; our legitimate interest is protecting your account); and, after you delete your account, one confirmation of the deletion (Art. 6(1)(c) GDPR together with Art. 12(3) GDPR).

**Weekly summary.** If the weekly summary is switched on in your settings, we send you an e-mail once a week, and only when something happened, with the number of new answers, sent requests and reminders. It contains no broker names and no reply texts. The legal basis is Art. 6(1)(b) GDPR. You can switch it off at any time in your settings or with the link in every summary, without signing in. It is switched on when you create your account.

We remove the content of these e-mails from our system as soon as our e-mail provider has accepted them, and immediately if delivery finally fails.
<!-- if retention.mailProviderForDays -->
Our e-mail provider keeps delivery records for {{retention.mailProviderDays}} days.
<!-- endif -->
<!-- if retention.mailProviderWhileDomain -->
Our e-mail provider keeps delivery records (sender, recipient, subject, times, delivery status) for as long as our sending domain is set up with it.
<!-- endif -->

## 10. When you contact us

If you write to us, for example at {{operator.email}}, we process your e-mail address, the content of your message and any other data you include, in order to answer you. The legal basis is Art. 6(1)(b) GDPR if your message concerns your account or the service, and Art. 6(1)(f) GDPR otherwise; our legitimate interest is to answer your message. We handle reports under Article 16 DSA (see the imprint) because the law requires it (Art. 6(1)(c) GDPR with Articles 16 and 17 DSA). We tell the account concerned who made a report only where this is strictly necessary (Article 17(3)(b) DSA).

## 11. Security and abuse prevention

- **Rate limiting.** To protect the service against abuse, the application counts repeated requests within a time window: per IP address, per e-mail address entered in the sign-up, sign-in and password forms, and per account for actions in your account. It does not store IP addresses or these e-mail addresses, only keyed hashes of them, and for actions in your account the internal account ID. It deletes these entries after one day.
- **Security log.** The security log of your account (see section 4) helps us protect your account and detect and investigate misuse.
- **Access by our team.** Every time a member of our team opens a reply, this is logged.
<!-- if assisted.filing -->
  Every time a member of our team opens the details of a request to file it through a form or by post, this is logged too.
<!-- endif -->
- **Encryption.** Your name, date of birth, contact details, your authorisation and the texts of letters and replies are encrypted with your account's data key. Our systems use it to write your requests, and our team can read a reply when it needs a person. Readable without this key are your country of residence, whether you live in California, which brokers your cases concern, their status, outcomes and dates, and the domains of senders and recipients. Replies we cannot assign to an account are encrypted with a key of our system. Passwords, recovery codes, one-time codes and session tokens are stored only as hashes or digests.

The legal basis for rate limiting, the security log and the logging of team access is Art. 6(1)(f) GDPR. Our legitimate interests are a secure and available service and the prevention and investigation of misuse.

## 12. Recipients

- **Hosting provider:** {{hosting.provider}} ({{hosting.location}}) hosts the application and its database on our behalf.
<!-- if backup.provider -->
- **Backups:** {{backup.provider}} ({{backup.location}}) stores our encrypted backups on our behalf.
<!-- endif -->
- **E-mail delivery provider:** {{mail.provider}} ({{mail.location}}) delivers our e-mails on our behalf.
- **Receiving replies:** {{inbound.provider}} ({{inbound.location}}) receives the replies of data brokers on our behalf.
<!-- if ai.unclearOnly -->
- **Sorting unclear replies:** {{ai.provider}} ({{ai.location}}) assists on our behalf with pre-sorting unclear broker replies after your profile details, references and links have been removed, without storing content or training models.
<!-- endif -->
<!-- if ai.allReplies -->
- **Sorting replies:** {{ai.provider}} ({{ai.location}}) assists on our behalf with sorting broker replies after your profile details, references and links have been removed, without storing content or training models.
<!-- endif -->
- **Data brokers:** before and after you sign, your account lists by name and with their country the brokers that receive your requests; our public data broker directory lists all of them. Each receives only the details described in section 7.

These service providers act as our processors (Art. 28 GDPR) and process data only on our instructions.

<!-- if billing -->
**Payment provider:** if you choose a paid plan, {{payment.provider}} handles the payment; section 20 explains which data it receives and in which role.
<!-- endif -->

We do not sell your data and do not use it for advertising.

## 13. Transfers to countries outside the EU and the EEA

**Our service providers** process your data in the countries named in section 12.
<!-- if providers.transferBasis -->
For providers outside the EU and the EEA, the transfer is based on {{providers.transferBasis}}. You can ask us for a copy of the safeguards at {{operator.email}}.
<!-- endif -->

**Requests to data brokers.** Some data brokers that concern your country are based outside the EU and the EEA. When we send a request to such a broker, the details in that request and the authorisation PDF are transferred to that country, again in every repeat round. Before you sign, your account shows the country of every broker, and you can leave out any broker.

- United Kingdom: adequacy decision of the European Commission, Implementing Decision (EU) 2021/1772 as renewed by Implementing Decision (EU) 2025/2574.
- Switzerland: adequacy decision 2000/518/EC.
- Canada: adequacy decision 2002/2/EC, for brokers subject to the Canadian Personal Information Protection and Electronic Documents Act.
- Israel: adequacy decision 2011/61/EU.
- United States: adequacy decision (EU) 2023/1795 (EU-US Data Privacy Framework), only for brokers on the Data Privacy Framework List. Our catalog does not record yet which brokers are on that list, so we treat every US broker like the brokers in the next point.
- All other countries, US brokers, and brokers whose country our catalog does not record: there is no adequacy decision and there are no appropriate safeguards. We send requests to these brokers only if you explicitly agree during setup (Art. 49(1)(a) GDPR). The possible risks are: the law there may not give you rights comparable to the GDPR, there may be no independent data protection authority you can turn to, and public authorities there may be able to access the data. You can withdraw this consent at any time in your settings. From then on, we send no new requests to these brokers.

The Commission lists its adequacy decisions at https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en.

## 14. How long we keep data

- Rate-limit entries: one day.
- Invitations: we delete an invited person's address once they have confirmed their account, otherwise after 30 days.
- Sign-ups that are never confirmed: deleted after 7 days. E-mail addresses you add but never confirm: deleted after 30 days.
- Sessions: deleted when they expire. One-time codes: deleted one day after they expire.
- Account e-mails: their content is removed from our system as soon as our e-mail provider has accepted them, and immediately if delivery finally fails.
<!-- if retention.mailProviderForDays -->
  Our e-mail provider keeps delivery records for {{retention.mailProviderDays}} days.
<!-- endif -->
<!-- if retention.mailProviderWhileDomain -->
  Our e-mail provider keeps delivery records (sender, recipient, subject, times, delivery status) for as long as our sending domain is set up with it.
<!-- endif -->
- Texts of the letters we send: removed 400 days after they were written.
- Texts of replies: removed 180 days after receipt.
- Copies of incoming e-mails at the provider that receives them for us: deleted immediately after we have stored them.
- Dates, statuses and hashes of letters and replies: kept as the history of your case for as long as your account exists.
- Replies to requests of a deleted account: if an e-mail carries the reply address or the reference of such a request, we do not store it, assign it to no other account and do not answer it.
- Other e-mails to our reply addresses that we cannot assign to a case: deleted completely after 30 days.
- Security log: each entry is deleted {{retention.securityLogMonths}} months after the event.
- Technical logs of our servers: {{retention.serverLogDays}} days. They contain no profile data but may contain your account ID.
- Access logs of the reverse proxy or hosting provider: {{retention.accessLogDays}} days.
- Messages you send us: {{retention.supportMonths}} months after the matter is closed.
- Backups: {{retention.backupDays}} days. The keys for your data are backed up separately and only for {{retention.keyBackupDays}} days.
- All other account and profile data, including the authorisation: for as long as your account exists.

When you delete your account, we delete all account and profile data and your data key at once. Encrypted copies in our backups are deleted after {{retention.backupDays}} days at the latest and can no longer be read once the backup of the keys has expired after {{retention.keyBackupDays}} days. Requests that have already been sent stay with the recipients, who must handle them under the law.

<!-- if billing -->
Invoices and accounting records are kept for the statutory periods described in section 20, also after you delete your account.
<!-- endif -->

## 15. Legal bases at a glance

- **Art. 6(1)(b) GDPR:** everything needed to provide the service you asked for, including your account, your profile, the authorisation, the requests, the replies and the weekly summary.
- **Art. 6(1)(c) GDPR:** processing that a legal obligation requires, for example answering requests under data protection law, the confirmation after you delete your account and keeping accounting records.
- **Art. 6(1)(f) GDPR:** invitations, access logs, rate limiting, the security log, security notices, the logging of team access, messages that do not concern your account and data about other people in broker replies (section 19). Our legitimate interests are opening the service step by step to invited people, a secure and available service, the prevention and investigation of misuse, answering messages, and handling and documenting our users' requests.
- **Art. 9(2)(f) GDPR:** special categories of personal data that a broker reply may contain (section 8).
- **Art. 49(1)(a) GDPR:** requests to brokers in countries without an adequacy decision, if you explicitly agreed (section 13).

## 16. Your rights

You have the following rights:

- **Access** (Art. 15 GDPR): in your account you can export all data we store about you as a JSON file: your account and settings, your profile and details, every authorisation you signed (with the PDF), your requests, letters and replies with their dates, your sessions and your security log. For the further information under Art. 15 GDPR, or if you cannot use the export, write to {{operator.email}}.
- **Rectification** (Art. 16 GDPR): you can correct your details in your account.
- **Erasure** (Art. 17 GDPR): you can delete your account at any time.
- **Restriction of processing** (Art. 18 GDPR).
- **Data portability** (Art. 20 GDPR): the JSON export also serves this purpose.
- **Objection** (Art. 21 GDPR): see below.
- **Revoking the authorisation** at any time, in your settings or by e-mail; this stops new requests (section 6).
- **Withdrawing consent** (Art. 7(3) GDPR): you can withdraw a consent at any time with effect for the future. Requests already sent are not affected.

To exercise your rights, write to {{operator.email}}.

### Right to object

Where we process your data based on Art. 6(1)(f) GDPR, you can object at any time on grounds relating to your particular situation. We will then stop the processing unless we can demonstrate compelling legitimate grounds that override your interests, rights and freedoms, or the processing serves to establish, exercise or defend legal claims.

### Right to lodge a complaint

You can lodge a complaint with a data protection supervisory authority, in particular in the EU member state of your habitual residence, your place of work or the place of the alleged infringement (Art. 77 GDPR). The authority responsible for us is {{authority.name}}, {{authority.address}}, {{authority.website}}. If you live in the United Kingdom, you can also complain to the Information Commission (ico.org.uk), which usually asks you to complain to us first. If you live in Switzerland, you can contact the Federal Data Protection and Information Commissioner (edoeb.admin.ch).

## 17. Automatic sorting of replies

<!-- if ai.disabled -->
We sort broker replies automatically using fixed text rules in seven languages. No learning model and no external service is involved.
<!-- endif -->
<!-- if ai.enabled -->
We sort broker replies primarily using fixed text rules in seven languages and recognised, anonymised reply templates. Where that is not enough and you have not turned off AI assistance in your account settings, we first remove your profile details, references, links and other personal identifiers from the reply text and have the redacted text pre-sorted by a non-learning language model hosted by {{ai.provider}} ({{ai.location}}) under zero data retention and without model training. You can switch off this AI assistance at any time in your settings; then only the text rules sort your replies.
<!-- endif -->
<!-- if ai.allReplies -->
The language model also reads the replies that the text rules place with confidence, after the same removal of your details. If it reads a reply differently, its reading applies only if a second language model hosted by {{ai.provider}} confirms it; otherwise the reply counts as unclear.
<!-- endif -->

Every classification leads to the next step without a person: a confirmed deletion, a no-data answer or a block-list entry closes the case until the next round; a first question about your identity is answered with a standard letter that points to your authorisation and asks the broker to name its specific doubt. If a broker asks for particular details from your profile, we send them only if the broker states that it needs them to find your record or you allowed that kind of detail during setup (section 5); otherwise a standard letter asks the broker to search with the details it already has, without any statement about you. If a broker announces an extension, we send a reminder only after it ends. If a broker asks for its form or for the original authorisation, we answer once with a standard letter or, where possible, let the form robot file the request (section 7). If a reply is unclear, a standard letter asks the broker once for a clear answer. Replies from other senders do not change your case. If a broker insists on proof of identity, refuses, or stays silent after the reminder, the round ends and the request goes out again in the next round. Bounced e-mails are sent again after a while. In our view this is not a decision within the meaning of Art. 22 GDPR, because it does not evaluate you and has no legal effect on you. If you think a reply was sorted wrongly, write to us, and a person will check it and reopen the case if needed.

## 18. Changes to this notice

We update this notice when the service or the law changes. We tell you about material changes by e-mail before they take effect. The date of the current version is shown at the top of this page.

## 19. Information for broker staff and other people

When we correspond with a data broker, we process the names, e-mail addresses, positions and messages of the broker's staff who write to us, and data about other people a reply names, for example recipients the broker lists or people copied in. We use these data only to handle our user's request, to document the outcome and to show the reply to the person the request concerns. The legal basis is Art. 6(1)(f) GDPR: our legitimate interest, and our user's, is to exercise and document the user's data protection rights. The source is the broker's reply. We delete the text of replies 180 days after receipt. E-mails to our reply addresses that we cannot assign are deleted after 30 days. If you received a confirmation code from us without asking for one, someone entered your address; we delete unconfirmed addresses after 30 days. You have the rights described in section 16, including the right to object.

<!-- if billing -->
## 20. Payments

If you choose a paid plan, we process your name, billing address, e-mail address, your plan, invoices and payment status. Payments are handled by {{payment.provider}}, which receives the data it needs to collect the payment [as our processor / as an independent controller under its own privacy notice]. We do not see your full card or account details. The legal basis is Art. 6(1)(b) GDPR. For keeping invoices and accounting records, it is Art. 6(1)(c) GDPR together with Section 147 of the German Fiscal Code (AO) and Section 257 of the German Commercial Code (HGB): we keep booking records such as invoices for 8 years and business letters for 6 years, counted from the end of the calendar year in which they were created. These records stay for that time even if you delete your account; they contain no profile data.
<!-- endif -->
