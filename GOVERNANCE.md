# Governance

Tarnblau is an open-source project stewarded through the [SomnaiseResearch GitHub organisation](https://github.com/SomnaiseResearch).
This file governs the source tree. A hosted service operated by Somnaise Research, its commercial terms and its
production infrastructure are not governed by this repository.

## Roles

- **Contributors** report issues, improve the catalog and documentation, review proposals and submit work under the DCO.
- **Reviewers** are trusted contributors who give substantive review without merge access.
- **Maintainers** have write access and are accountable for scope, review quality, releases, security response and
  moderation.

Repository permissions and [`.github/CODEOWNERS`](.github/CODEOWNERS) are the source of truth for current authority. The
project starts in a founding-maintainer phase; maintainers should share review and release access as sustained
contributors emerge.

## Decisions

Routine, compatible changes use lazy consensus through issues and pull requests. Open a proposal first for:

- a breaking API, schema, migration or data-format change;
- a new runtime dependency, network integration or data processor;
- a change to what is sent to data brokers, to the letters or to the authorisation;
- a legal or compliance claim in the product or documentation;
- licensing, governance or contribution-policy changes.

A proposal describes the problem, alternatives, compatibility and migration impact, privacy and security effects and
a rollback. Consensus is sought but does not require unanimity; if agreement is not possible, maintainers record the
decision and its reasons. Security discussions may stay private until disclosure is safe.

## Branches and review

`main` is the only long-lived branch. Work happens on short-lived branches merged through pull requests that pass the
required checks: CI, CodeQL, dependency review, the security scans, DCO and CLA. Force pushes to `main` and moving
release tags are not allowed.

Once two active maintainers exist, a substantive change needs approval from a maintainer who is not its author. During
the founding phase, the founding maintainer may merge after all checks pass and a self-review is recorded on the pull
request.

Dependabot's minor and patch updates merge themselves. For them the required checks and a week of waiting after the
release take the place of a review; a fix for a known vulnerability does not wait. A new major version needs a
maintainer.

## Catalog entries

Every broker entry must be backed by public sources with short quotes. A correction that changes where requests are
sent (an e-mail address or the automation mode) needs a source checked within the last 30 days. Maintainers may pause a
broker operationally at any time when there is doubt.

## Releases

Only maintainers with release permission create tags or publish images. A release comes from a reviewed commit on
`main`, passes all checks and carries changelog entries. Tags are immutable; a failed release is replaced by a new
version.

## Community and hosted boundary

The repository contains everything needed to run the service: web app, API, engine, dispatcher, inbound service,
catalog, migrations and container definitions. Billing, plan enforcement and the administration of a hosted service,
if they exist, are kept separate. Apache-2.0 permits commercial use; a hosted edition has no special rights over outside
contributions.

## Contributions and amendments

Contributions are accepted under Apache-2.0 with a per-commit [Developer Certificate of Origin](DCO) sign-off and the
public acceptance of the [Contributor License Agreement](CLA.md). Governance changes need a public issue and pull
request describing their impact.
