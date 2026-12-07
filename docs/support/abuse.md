# Abuse reports: details entered by someone else

The service confirms every e-mail address by code, but it cannot check names, postal addresses or phone numbers.
Someone could therefore file requests with details of another person. The terms forbid it (section 4) and allow the
operator to end the contract for it (section 8). This is how to handle a report.

1. **Receive.** Reports arrive at `TB_OPERATOR_EMAIL` (the imprint describes how, Art. 16 DSA). Confirm receipt
   without delay (Art. 16(4) DSA). Ask only for what you need to find the detail: the kind (address, phone number or
   e-mail address), the value and the country. Do not ask for identity documents.
2. **Check plausibility.** The reporter should be able to show that the detail is theirs, for example by writing from
   the e-mail address in question, or by forwarding a broker's letter that names our request. Note what you checked.
3. **Find the accounts.** In the operator console, open "Abuse report" and search for the detail. The search uses the
   keyed index of the detail and shows only the matching accounts, whether the detail is confirmed and the profile
   status; it decrypts nothing. Each search is written to the audit log.
4. **Stop the disclosure.** Remove the detail from each account that holds it ("Remove the detail"). Requests that
   still need it are held before they are sent. If the account files requests only for someone else, revoke its
   authorisation as well ("Revoke the authorisation"): no further letters go out.
5. **Write to the account holder.** Tell them which detail was removed and why, and ask them to stop (terms
   section 8). If it continues or the account clearly belongs to someone else, end the contract and delete the
   account. Every such message is a statement of reasons under Art. 17 DSA and states: the measure taken; the facts
   it rests on and whether it followed a report; that a person decided, without automated means; the provision of
   the terms (section 4) and why the account breaches it; and how to challenge it (reply to us for a second review by
   a person, or the courts).
6. **Answer the reporter** within one month (Art. 12(3) GDPR): what you did, that requests already sent stay with the
   brokers, and that they can ask those brokers directly to delete the data. No further letter carries the detail.
   The answer is also the notice of the decision under Art. 16(5) DSA, so name the ways to challenge it.
7. **Document** the report, the checks, the steps and the answers, and keep the record for
   `TB_RETENTION_SUPPORT_MONTHS` months after the matter is closed.

A report about a whole account (for example "someone uses my name") follows the same steps with the e-mail address
of the account or a broker letter as the starting point.
