# Broker catalog

Every data broker Vergissmich knows is one JSON file in [`brokers/`](brokers). The schema lives in
[`src/schema.ts`](src/schema.ts); editors pick up [`schema/broker.schema.json`](schema/broker.schema.json) for
completion and validation.

## An entry

```json
{
  "$schema": "../schema/broker.schema.json",
  "id": "example-data",
  "name": "Example Data",
  "legalName": "Example Data GmbH",
  "website": "https://example-data.example",
  "categories": ["address-trading"],
  "jurisdictions": ["DE"],
  "headquarters": "DE",
  "summary": { "en": "Example Data rents consumer addresses for advertising mail.", "de": "Example Data vermietet Verbraucheranschriften für Werbebriefe." },
  "dataCategories": ["name", "address"],
  "removal": {
    "email": "datenschutz@example-data.example",
    "emailLanguages": ["de"],
    "formUrl": null,
    "postal": null,
    "identifiers": ["name", "address"],
    "optionalIdentifiers": [],
    "agents": "accepted",
    "identityCheck": "may-request-id",
    "suppressionList": true,
    "notes": null
  },
  "automation": "email",
  "status": "active",
  "sources": [
    {
      "url": "https://example-data.example/datenschutz",
      "evidence": "Anfragen zum Datenschutz richten Sie an datenschutz@example-data.example",
      "supports": ["email", "identifiers"],
      "checkedAt": "2026-12-06"
    }
  ],
  "verifiedAt": "2026-12-06",
  "verification": "verified"
}
```

## Rules

- **Sources for every fact.** Each e-mail address, form and policy statement needs a public source with a short
  verbatim quote in `evidence`. The build rejects an e-mail without a source that supports it.
- **Automation.** `email` needs a published privacy or rights address and must not be used when the broker refuses
  representatives. `assisted` means an operator files the request (form, portal, post). `unsupported` is for official
  registers and other cases where an erasure request does not apply.
- **Minimal identifiers.** `identifiers` lists only what the broker needs to find a record. The engine sends nothing
  else.
- **Neutral copy** in English and German, without en or em dashes.
- **Verification.** `verified` when every fact was checked on the sources, `partial` when some facts come from search
  results only, `unverified` for imported data. Production instances send only to `verified` and `partial` entries.
- **Research etiquette.** Respect `robots.txt`; never submit forms, create accounts or contact brokers while researching.

## Commands

```console
npm run build --workspace @forget-me/catalog   # validate and regenerate generated/catalog.json and the JSON Schema
npm run catalog:check                          # what CI runs: fails on invalid files or an outdated bundle
```

Commit the regenerated bundle together with your change.
