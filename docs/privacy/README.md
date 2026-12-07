# GDPR documentation for operators

Whoever runs an instance of Vergissmich is the controller for the personal data it processes. These documents describe
what the software does so that an operator can complete their own records. They are templates, not legal advice:
review them with your data protection officer or a lawyer before you accept real users.

| Document | Purpose |
| --- | --- |
| [records-of-processing.md](records-of-processing.md) | Article 30 record for every processing activity of the service |
| [toms.md](toms.md) | Technical and organisational measures (Article 32), with references to the code |
| [retention.md](retention.md) | What is kept, for how long, and what deletes it |
| [dpia-screening.md](dpia-screening.md) | Screening for a data protection impact assessment (Article 35) |
| [dpia.md](dpia.md) | Draft of the data protection impact assessment for a public, hosted instance |
| [breach-response.md](breach-response.md) | What to do when something goes wrong (Articles 33 and 34) |
| [data-subject-requests.md](data-subject-requests.md) | How users exercise their rights against the operator |

The public legal texts (privacy notice, terms, imprint, accessibility statement) are in `apps/web/content/legal/`.
Their `{{placeholders}}` are filled at request time from environment variables (see the legal settings table in
[../self-hosting.md](../self-hosting.md)). In production the legal pages refuse to render, and the web container
reports unhealthy, until every required setting is present.

Open questions an operator has to decide:

- The legal form of the authorisation and whether filing requests on behalf of users is a legal service under the
  German Rechtsdienstleistungsgesetz in your setup.
- The mail provider (DPA, location, retention of message content and logs), hosting provider and backup location.
- Whether a data protection officer is required (Article 37 GDPR, § 38 BDSG); in Germany one is required as soon as
  the processing needs a DPIA.
- The supervisory authority to name in the privacy notice.
