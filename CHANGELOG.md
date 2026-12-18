# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Five brokers from the lists other removal services work through, each with its own privacy policy as the source:
  Yasni (a German people search engine), AdDefend and Gadsme (online advertising), MaxMind (IP geolocation) and
  Affinity Answers (advertising measurement).
- Every catalog entry says whom its data is about (`audience`): private persons, or people only in their working
  role (sales contact databases, company information, company register portals, professional directories, business
  credit bureaus). Requests to the latter go out only when the person switches on professional listings during setup
  or in the settings, since they hold nothing about a private person; switching it off ends those cases, as for
  credit bureaus. A round that ended without the person's result for a broker that left their plan ends quietly at
  its next round instead of waiting. Broker pages say when a broker is only about people at work.
- Replies without our reply address, thread or reference are matched by the sender's broker domain together with the
  person's full name or verified e-mail address in the text; a domain alone never assigns a reply, so a late answer
  about somebody else cannot show up in another account. Mail that still fits nobody is read by the rules on arrival
  instead of waiting for review, and an hourly sweep assigns it once it fits, for example after the request went out.
- An optional form robot (Compose profile `robot`, `TB_ROBOT_URL`, `TB_ROBOT_TOKEN`) files a request through a
  broker's web form when the person allows it for that case on the case page.
  - It works from a catalog recipe, the first one being for Media Information Systems.
  - It enters only details the broker documents as needed or the person switched on.
  - It ticks only statements the person confirmed, and asks the person for anything only they can answer, such as a
    salutation.
  - It creates no accounts, accepts no terms and uploads nothing. It stops at captchas and at a robots.txt
    exclusion.
  - It runs in a fresh headless browser that blocks every host the recipe does not name.
  - What it entered and the website's answer are kept, encrypted, as evidence.
  - The privacy notice and the terms describe it only on instances that run it.
- Form robot recipes for Acxiom Deutschland, CACI (UK) and Deeplead, each checked against the live form with made-up
  details and without submitting. A recipe may now type the person's verified work e-mail address, for B2B brokers
  that find people by it, and then lets the broker answer the person.
- Operators can confirm a reply's sender domain as the broker's own, for example its external data protection
  officer, from the review card. This works only for a reply that passed DMARC and never for a public mailbox
  provider. Replies from that domain then count like the broker's own for every person. The step is logged, waiting
  replies from there are checked again, and the admin page lists every confirmed domain with a way to remove it.
- A person can mark a waiting case as done after filing the request themselves: on the broker's form, by letter,
  by answering an identity question, or by confirming the broker's link. The case then waits for the broker. Because
  the broker answers the person directly, we ask them at the deadline how it went instead of reminding the broker.
  They can report the answer, an extension or no answer at all. A complaint draft for such a request says they filed
  it themselves, without our reference or authorisation.
- `TB_LLM_SCOPE=all` lets the model read every broker reply as a cross-check of the rules. If both read a reply the
  same way, the rules' result stands; a reading the model contests applies only if the second model confirms it,
  otherwise the team decides. The privacy notice says whether only unclear replies or all replies go to the model.
- Optional privacy-first LLM fallback for unclear broker replies (off by default, `TB_LLM_MODE=off|shadow|safe|full`,
  designed for Hetzner Inference `Aleph-Alpha/Kolibri-1` on DE/EN and `zai-org/GLM-5.3-Flash` on other EU languages):
  - Deterministic two-wall PII redaction (`packages/core/src/redact.ts`) that strips quoted outbound letters and masks
    all known profile details, references, raw URLs, non-broker e-mails, IBANs and phone numbers before any text leaves
    the engine.
  - Zero-cost anonymised broker template cache (`broker_template_cache`, storing only structural SHA-256 hashes per
    broker domain, never plaintext or user identifiers), seeded by operator labels and verified model decisions.
  - Isolated egress-only `classifier-proxy` container (`compose.yaml` profile `ai`, dedicated internal `classifier`
    network, zero DB/vault access, second-wall PII rejection, strict `json_schema` output, zero prompt logging) so
    `engine` remains completely air-gapped without internet access.
  - Prompt-injection guardrails, verbatim evidence-quote verification, asymmetric confidence thresholds (`0.85` safe /
    `0.92` terminal), 1-click model suggestion badges in the operator review queue, per-account opt-out switch in
    settings (`users.ai_classification`), and updated privacy notice, DPIA and ROPA templates.
- Light, dark and playful 8-bit pixel appearance modes across the website, authentication pages and signed-in
  dashboard, controlled by a zero-storage, zero-cookie theme switcher that respects `prefers-color-scheme` on load
  and adapts toasts, borders, shadows and typography without third-party scripts or browser storage.
- Zero-touch broker reply automation:
  - HTML-to-text conversion (`htmlToText`) now preserves `https://` and `mailto:` link targets when the visible link
    label does not already show them, so HTML-only confirmation buttons remain detectable and clickable.
  - Bounded, zero-dependency PDF text extraction for broker reply attachments (`application/pdf`, supporting
    `/FlateDecode`, WinAnsi and `/ToUnicode` CMaps while skipping echoed `authorisation.pdf`), so brokers that send
    deletion confirmations inside attached PDFs are classified and closed automatically.
  - Resilient `TB-XXXX-XXXX` reference matching across reformatted separators (spaces, underscores, line wraps, stripped
    hyphens), employee-departure detection feeding into same-domain redirects, and automatic recovery from
    `confirmation-link` `action-needed` states once the broker confirms processing.
  - Hourly self-healing engine watchdog (`sweepStalled`) that re-queues overdue deadlines, due repeat rounds and
    uncomposed queued requests for active profiles if a scheduled job was lost or dead-lettered, plus updated weekly
    digest counts for all new reply/action events.
  - Automatic Article 12(2) GDPR / UK GDPR / Swiss FADP form-pushback letters when a broker demands a separate web
    form on first reply, keeping the statutory deadline running without bothering the user.
  - Automatic requested-detail follow-up letters (`info-reply`) when a verified broker asks for an additional profile
    detail (such as postal address, phone number or date of birth) that the user already holds on file and was withheld
    initially under data minimisation.
  - Automatic same-domain privacy redirect (`redirect`) when an unmonitored mailbox or broker reply points to a
    replacement privacy address on the broker's own verified domains.
  - Confirmation-link reply detection (`confirmation-link`) that surfaces portal verification links cleanly as
    "Needs you" without auto-clicking external URLs or sending irrelevant identity pushbacks.
  - Optional `removal.replyDomains` field in the broker catalog schema plus safe host prefix stripping (`de.`, `www.`,
    `privacy.`, etc.) to avoid false unexpected-sender reviews from legitimate group or country domains.
  - Hard-bounce auto-pause circuit breaker (`TB_BOUNCE_PAUSE_AFTER`, default `3` within 30 days) that automatically
    pauses brokers with dead addresses in `broker_overrides` without overwriting manual operator overrides.
  - Self-healing case planning in `planUser`: cases previously held (`request.held`) automatically start a new round
    once required identifiers or broker settings are valid again.
  - One-click supervisory authority complaint draft generation (`GET /api/dashboard/cases/:id/complaint`) for
    `unresponsive` and `rejected` cases with official authority portal links, copy and `.txt` download in German and
    English.
- Invitations for private instances: an admin invites an address in the console and sends the sign-up link
  personally; only that address can join, and the invitation ends once the account is confirmed or after 30 days.
- An own host for the app (`TB_APP_ORIGIN`, for example `app.tarnblau.example`): account pages and sign-in answer
  there, the website on its own host, and each redirects to the other. Mails link to the app on its host.

### Changed

- The primary model is configured as Aleph-Alpha/Bienenelfe-1: Aleph Alpha renamed Kolibri to Bienenelfe, and
  Hetzner already answers the old name with the new model, lists and bills only the new one. Nothing changes in how
  replies are read. The live benchmark (41 cases) still passes completely. Qwen4-35B-A3B was compared and not taken: as primary it passed
  everything at twice the latency, as second model it misjudged one safety case (partial deletion with an ID demand).
  The benchmark now counts the primary model under either name and prints one line per model called.
- A person who runs the service for themselves (their signed name is the operator's) now gets requests out to brokers
  that refuse agents but take e-mail, such as ABIS and SAZ: the request is their own, so it goes by e-mail instead of
  being left out as form only. Brokers that always want an identity document stay out.
- The form robot now also files forms that make the sender tick a statement, but only these three: that the service
  acts with the person's authorisation, that the person's details are accurate (the person confirms that in the
  authorisation) and that the privacy notice the form refers to was taken note of. The authorisation of 9 December
  2026, which nobody had signed yet, says so instead of excluding every statement; a question only the person can
  answer still keeps a form from running unattended. People whose authorisation does not cover forms yet see a notice
  on the overview with a link to it, since brokers that take requests only through their form get none until then.
- The overview's history is now cumulative progress since the first request: brokers contacted, still in progress and
  done, per day, with a readout for any day by pointer, touch or arrow keys. It counts the same cases as the tiles
  above it, so it ends on their numbers; the 30 day bars before counted sent letters and every closed round, cancelled
  cases included, and disagreed with the tiles.
- The app's sections moved from the sidebar into a top bar that stays in view; the address and sign-out sit behind the
  initial at its right, the legal links close every page. Below the lg breakpoint the sections open from the menu
  button as before.
- Every case now runs on its own: no case waits for the person or for the team any more, and the person sees two
  states only, done (deleted, no data held, or blocked) and in progress.
  - An unclear reply, or a reading the model contests without the second model's confirmation, gets one
    clarification letter; after that the deadline and the reminder take their course.
  - Replies that fail DMARC or come from an unconfirmed foreign domain are kept in the timeline and change nothing.
    A reply from a curated helpdesk that answers its own receipt of our letter, rather than the letter itself,
    still counts.
  - A broker that insists on its form gets the form robot where it can file there, otherwise the deadline takes its
    course. A demand for the original authorisation gets the Art. 12(2) answer once.
  - A broker that insists on proof of identity, refuses or stays silent after the reminder ends the round; the
    request goes out again at the person's interval. Bounced and held requests go out again on their own.
  - Brokers that accept only a form or a letter get a case only where the robot can file for the person; their
    other cases end quietly and are not listed. Cases left waiting from before are moved back onto the autopilot by
    the hourly maintenance.
  - The weekly summary no longer counts cases with the team or cases waiting for the person.
- The form robot files on its own, without an approval per case, under the authorisation of 9 December 2026 (or
  for someone who runs the service for themselves). It runs only recipes without statements to tick or questions
  only the person can answer. A recipe that lets the broker answer the person must name the confirmation on its own
  page as the outcome (`outcome`); Deeplead's does.
- New authorisation version 2026-12-9: it covers filing through forms without approving each filing, opening a
  broker's confirmation links, standard answers to questions about further details, a form or an unclear reply,
  and repeating requests after a refusal. Older authorisations keep working for e-mail requests.
- The identity reply no longer promises that the person will answer the broker themselves.
- Terms (version 2026-12-09) and privacy notice describe the automatic steps instead of review by the team and tasks
  for the person.
- The rules read "please visit our privacy center to submit your request" and "requests made through other channels
  cannot be processed" as a demand for the form, and "added you to its blacklist" as a block-list entry.
- Media Information Systems: requests go to the controller's privacy address instead of its external data
  protection officer, whose replies still count.
- The app's addresses lost their `/app` prefix (`/de/anfragen`, `/en/requests`; the overview is `/de/uebersicht`
  and `/en/overview`, the setup `/de/einrichtung` and `/en/setup`). The old addresses redirect.

### Removed

- The operator review queue, its case tools (labelling a reply, resolving, cancelling, retrying, marking a form as
  submitted, confirming a reply domain from a reply), the "check again" button and assigning unmatched mail by hand:
  nothing waits for an operator any more. The admin page is now the operations page ("Betrieb"): figures of the last
  seven days, the catalog's health, unmatched mail for information, invitations and abuse reports.
- Filing a waiting case oneself, reporting its outcome, approving the robot case by case, the complaint draft panel
  and the "repeat after refusal" button on the case page, with their API routes.

### Fixed

- Global Group gets requests by e-mail: its privacy notice for people in its data pool (May 2024) names
  datenschutz@global-group.de, while both of its web forms are protected by Cloudflare Turnstile, which the form robot
  never passes.
- Accounts are kept apart when one is deleted. Replies to a deleted account's requests lost their request and fell
  back to matching by name; since the operator's name is in every letter as the person's agent, such replies could
  land in the operator's own account and even be answered with the operator's details. Now:
  - mail that carries our reply address or a request reference of ours that no longer exists is dropped on arrival
    (not stored, not assigned, not answered) and cleared from the mailbox; stored ones go with the hourly sweep;
  - the operator's name (and representative) never assigns a reply by name;
  - a reply that names another request of ours changes nothing in a case, and details, redirects and model-led
    answers go out only for replies that show they are about that case's request.
- Tel.fr and annuaire-inverse-france.com were shut down (every page answers HTTP 410, the start page says the service
  was permanently decommissioned): the catalog marks the broker defunct, so the catalog monitor stops checking it.
- The settings no longer stretch a card to its neighbour's height: security, more brokers and your data each take a
  full row with their parts side by side, so no card shows a large empty area. The third-country note names the
  countries after a colon instead of a sentence that needed an article ("in den Vereinigten Staaten").
- Infobel's catalog entry pointed at a privacy page that no longer exists (the catalog monitor failed on it 29 times
  in a row). Its current privacy policy names the DPO form at dpo.infobel.com and a postal address, but no e-mail
  address, so the entry now uses the form and stops relying on the old address.
- The app's pages line up: the top bar shares the page's frame, the settings and admin cards sit in rows of equal
  height, the progress chart fills its card, and signed-in devices show browser and system instead of the raw user
  agent. The admin page is called Admin and has a cog icon.
- The own mail server evaluates DMARC at the sender's organizational domain when its own domain publishes no record,
  as RFC 7489 requires: OpenDMARC now gets the public suffix list. Before, mail from a subdomain (a broker's helpdesk
  at a ticket platform, a broker's mail subdomain) was recorded as `dmarc=none`, so genuine answers from there could
  never count and forged ones were not marked as failing.
- The form robot treats a page that asks a captcha or bot challenge service for anything as showing a captcha, even
  though it blocks that service. Until now a reCAPTCHA it had blocked never appeared on the page, so the robot would
  have filled in the form and failed at the end.
- The form robot reads robots.txt a second time before treating it as unreachable, so a dropped connection no longer
  hands a case back to the person.
- The case page shows the request text only when the broker's form has a field for it.
- A reply that held its case in review and that reprocessing now reads as an auto-reply hands the case back to waiting,
  also when it failed DMARC. Until now such a case stayed on "action needed" with nothing left to review.
- A label an operator sets by hand is recorded in the audit log (`operator.labeled-message`), like every other
  operator action on a person's data.
- Replies from e2ma.biz count as e2ma's own: its imprint names info@e2ma.biz.
- When a broker asks for further details, the autopilot sends only kinds the broker documents as needed or the person
  switched on during setup, as the privacy notice says; for any other kind the broker gets the clarification letter,
  which discloses nothing new. That letter no longer states in the person's name that they are not a customer of the
  broker, a fact nobody confirmed and the authorization rules out, and it no longer cites Art. 11(2) GDPR.
- Reply classification and quote stripping are much more accurate across real-world broker e-mails: multi-line Gmail
  quotes, Exchange separators and re-wrapped lines of our own letter are stripped; standard legal retention caveats
  attached to deletion confirmations no longer trigger false refusals; negated or completed identity mentions and
  generic contact-form footers no longer trigger false identity or form demands; bare greetings paired with follow-up
  questions go to review instead of sitting as acknowledged; delivery delay notices are treated as auto-replies and
  unmonitored mailboxes as bounces.
- Inbound matching now also matches an unambiguous `TB-XXXX-XXXX` request reference in the e-mail body when a broker's
  ticket system strips both the reply address and the subject line.
- Case and request state transitions are more autonomous and consistent: ticketing-system acknowledgments from external
  helpdesk domains (without DMARC failure) keep cases in `awaiting-reply` instead of pausing deadline reminders; late
  deletion confirmations arriving after `unresponsive` update the case automatically; out-of-order `sent` events cannot
  regress a settled case; delayed acknowledgments no longer overwrite `action-needed`; operators can recover cases via
  `auto-reply` or reclassify closed requests; operator `rejected`/`unsupported` resolutions no longer schedule repeat
  rounds; cancelled cases close open requests and do not inflate outcome totals; and the operator review queue
  prioritises e-mail review items ahead of assisted form/post brokers.
- Signing out (or losing a session) no longer causes a redirect loop between the app and sign-in: signing out, session
  expiry and account deletion clear the client cache before navigating, and the sign-in and sign-up pages wait for a
  fresh, error-free session answer before opening the account.
- After signing in, the app opened the account only after a reload: it acted on the sign-in page's earlier
  "signed out" answer. The session is looked up again before the account opens, and the app waits for a fresh
  answer before it sends anyone to sign-in.
- Signing in again in the same browser replaces that browser's session instead of adding another one to the list
  of signed-in devices.
- The logo on the sign-in pages leads to the website, also when the app has its own host.
- The catalog monitor confirms an error answer to `HEAD` with `GET`: many servers answer `HEAD` with 404 or 429
  and serve the page, which marked working broker pages as failing.
- Canonical links, language alternates and the sitemap named `http://localhost:3000`, because the website's image
  was built without the public origin; Compose now passes it, the app's origin and the brand as build arguments.
- Signed-in people who open sign-in or sign-up go straight to their account, and the site header offers the
  dashboard instead of sign-in.
- "Next" in the setup wizard saves an e-mail address, a postal address or a phone number that was typed but not
  added with its own button, and asks to complete a half-filled address instead of dropping it.

## [0.1.0-alpha.1] - 2026-12-07

First public prerelease of Tarnblau: the community source, for evaluation and self-hosting.

### Changed

- Rebuilt the project as an npm-workspace monorepo (v2). The German-only prototype is preserved as the tag
  `prototype-v0`.
- The project is called Tarnblau (it was Forget Me, then Vergissmich). Settings use the prefix `TB_`, packages the
  scope `@tarnblau/*`, and request references read `TB-XXXX-XXXX`.
- Letters are the person's own requests in the first person, which the service transmits unchanged in their name and
  whose replies it receives for them. The person signs a confirmation and authorisation with a signature drawn on
  screen (or, where drawing is not possible, by typing their name); an instance run by its operator for themselves
  produces a confirmation without an authorisation.
- Identity questions get one standard answer; when a broker insists, the case waits for the person.

### Added

- `TB_RETENTION_MAIL_PROVIDER_DAYS=domain` for mail providers that keep delivery records for as long as the sending
  domain is set up with them; the privacy notice then says so instead of naming a number of days.
- Fully automatic removal: one authorisation, letters in seven languages for the GDPR plus UK GDPR, the Swiss FADP and
  the CCPA, automatic answers to identity requests, reminders after the statutory deadline and repeat rounds every 2,
  3 or 6 months.
- Engine, dispatcher and inbound services that share a Postgres job queue and scale horizontally.
- Per-person envelope encryption with key rotation and crypto-shredding on account deletion, blind indexes, scrypt
  passwords, TOTP two-factor authentication, rate limits and an audit log.
- Self-service export of all personal data and account deletion.
- Broker catalog v2: one JSON file per broker with sources and quotes, validated in CI.
- Website in English and German with a page per broker, country and category, guides, sitemap and structured data.
- Dashboard: setup wizard, progress, case timelines with letters and replies, settings and an operator review console.
- Open-source project setup: Apache-2.0, DCO and CLA checks, issue claims, CodeQL, dependency review and secret scans.
- HTML e-mails in the design of the website, next to the plain text: account mails and the weekly digest with the pixel
  night band, letters to brokers in a sober letterhead with exactly the words of the plain-text letter. No images,
  no remote content, one progressive style block; `npm run emails:preview` renders every mail and can send them to
  Mailpit.
- Optional Compose profile `mail` (docker-mailserver 17): an own MX for broker replies that the inbound service reads
  over IMAPS, with SPF, DKIM and DMARC checks, MTA-STS, a certificate from Caddy, rate limits and mailbox quotas. It
  only receives; letters and account mail still go through the mail provider. `compose.mail-test.yaml` tests it
  locally with Mailpit, and `npm run --silent keys -- --mail` creates its login.
- The inbound service deletes polled IMAP messages once they are stored (`TB_IMAP_AFTER_INGEST=move` keeps them in
  `Processed`), and one message that fails no longer holds up the others.
- Delivery status notifications about our letters are recognised: a letter that bounced is marked as such and its case
  goes to operator review instead of waiting for the deadline. The case page shows them as delivery failure notices.
- Received mail is stored once per Message-ID (unique index), so several inbound replicas may poll the same mailbox.
- Requests to brokers established in the EU or the EEA, the United Kingdom or Switzerland invoke the law of the
  broker's seat, wherever the person lives; UK and Swiss requests for people in the EU add that the GDPR may apply as
  well (Art. 3(2) GDPR). From the second round on, requests refer to the earlier one and keep the objection in force.
- A "needs you" status: when a broker asks for its form or for an authorisation on paper (Section 174 BGB and its
  equivalents), the person sees it at once with the broker's e-mail, form and address; the weekly summary leads with
  such cases.
- Operators can read mail that matched no request (logged) and assign it by the reference of our letter, and can
  handle abuse reports: find the accounts that entered a detail through its keyed index, remove it there and revoke an
  account's authorisation (`docs/support/abuse.md`).
- Consent to changed terms: the app asks for it with a notice until the person agrees, and records version and time.
- Credit bureaus are written to only when the person switches them on (migration 0007).
- A draft data protection impact assessment (`docs/privacy/dpia.md`).
- The open source page names the version and, with `TB_SOURCE_REVISION`, the commit an instance runs.
- Mailbox mode (`TB_MAIL_MODE=mailbox`): an instance can send from one ordinary mailbox over SMTP and read the replies
  from it over IMAP, without a mail domain, DNS records or a mail service. Mail in the mailbox that belongs to no
  request stays untouched.
- Replies are also matched through the request reference in their subject, in every mode.
- `TB_SEND_DAILY_LIMIT` holds letters beyond a daily number until the next UTC day; confirmation codes are never held.
- Invite-only sign-up for private instances: while public sign-up is closed, `TB_SIGNUP_ALLOWLIST` names the addresses
  that may still join through the invitation link `/de/registrieren?invite`; any other address gets the usual answer
  and no account.
- The imprint and the terms describe how to report illegal content and what follows (Articles 14, 16 and 17 DSA).
- A fourteen-second motion preview at the top of the README, rendered by `scripts/readme-animation/render.sh`.

### Security

- One-time codes and two-factor recovery codes are stored as keyed hashes (blind-index key) instead of plain SHA-256,
  so the short codes cannot be recovered from a copy of the database. Recovery codes created before this change no
  longer work; create new ones in the settings.
- Letters keep a keyed digest of their content instead of a plain SHA-256; account mails keep none.
- The HTML-to-text conversion of incoming mail runs in linear time and decodes character references in one pass.
- A matched reply changes a case automatically only when it comes from one of the broker's own domains (its website,
  its privacy mailbox or the recipient of the letter) and does not fail DMARC; other replies go to operator review.
- A bounce that arrives after the broker has answered, or after the request was closed, no longer reopens it.
- Data minimisation by default (Art. 25(2) GDPR): each broker receives only the details it states it needs. Details a
  broker merely lists as helpful go to it only for the kinds the person switches on, and brokers that document
  nothing receive the name. The account e-mail address is used in requests only after an explicit choice, and every
  e-mail address can be removed again (migration 0004).
- Every retention period of the privacy notice is applied: unconfirmed sign-ups after 7 days, unconfirmed e-mail
  addresses after 30 days, unmatched mail after 30 days and security log entries after
  `TB_RETENTION_SECURITY_LOG_MONTHS` (default 12); account mail loses its content at the final delivery failure.
- Legal texts read providers, locations, the supervisory authority, retention periods and representatives from the
  configuration; in production an incomplete legal page fails and the web healthcheck with it.
- Sign-up records the accepted terms version, time, language and age confirmation, and stays closed in production
  until `TB_PUBLIC_SIGNUP=1`.
- The data export contains everything stored about a person: every authorisation with its PDF, sessions, excluded
  brokers, settings, the full security log and message metadata.
- One-click unsubscribe from the weekly summary (List-Unsubscribe, RFC 8058) with a signed link.
- Other names entered in the setup are named in requests; the birth date goes only where it is needed or allowed.
- Brokers that accept only a form or a letter are shown as such, with the form, the postal address and the
  authorisation, and no longer count as contacted or as "with our team". The site counts only brokers that
  production writes to.

### Fixed

- Deadlines end after their last day, moved past weekends and holidays most EU countries share (Regulation No
  1182/71), plus one more working day for a national holiday that list does not know, so a reminder never claims an
  expired period too early; Swiss requests get 30 days, and an identity question restarts the period from our answer.
- The authorisation says that reminders follow the statutory period or, where the law sets none, the period asked
  for in the request (version 2026-12-5).
- Authorisation 2026-12-3 no longer promises a notice to brokers after revocation or passing on later replies; it
  names countries with their article, and the PDF is tagged with language and title for screen readers. The settings
  offer a newer version for signing; the signed one stays valid until then.
- Pages of catalog entries that are not verified yet no longer promise automatic requests, and pages of brokers without
  an EU adequacy decision say that requests need explicit consent.
- Operator retries follow the person's exclusions, third-country consent and credit bureau choice.
- Navigation regions and close buttons are named in the page language.
- The backup guide keeps the data keys out of the data backups, as the privacy notice promises.
- Log fields named `message`, `level`, `service` or `time` no longer replace the line's own keys; they are written as
  `field_message` and so on.
- The session cookie is renewed whenever the session is extended, so it lasts 14 days after the last use.
- Mail typesetting runs in linear time; the HTML mails keep link colours in Samsung Email, no longer wrap the code
  label, stack tiles and key value rows on phones, and show the business details of letters in both parts.
- Sign-in pages keep the scene below the text at every window height; long URLs in the operator console wrap.

[Unreleased]: https://github.com/SomnaiseResearch/tarnblau/compare/v0.1.0-alpha.1...HEAD
[0.1.0-alpha.1]: https://github.com/SomnaiseResearch/tarnblau/releases/tag/v0.1.0-alpha.1
