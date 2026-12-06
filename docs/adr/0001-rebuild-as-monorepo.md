# 1. Rebuild as a monorepo with separate services

Date: 2026-12-06 · Status: accepted

## Context

The prototype (tag `prototype-v0`) was a German-only Node application with SQLite, Lit components and Hono templates.
Almost every broker (205 of 210) was gated behind manual operator steps, pilot codes and per-route policies, so people
still depended on someone filing their requests. It ran on a single host and had no English version.

## Decision

Rebuild as an npm-workspace monorepo: a Next.js web app, a Hono API and three background services (engine, dispatcher,
inbound) that share Postgres and a SQL job queue. Automatic e-mail requests are the default for every verified broker
with a published privacy address; operators handle only what cannot be automated. The catalog becomes one sourced
JSON file per broker. No production users or data existed, so no migration was needed.

## Consequences

- People enter their details once; everything after that runs without them.
- Services scale horizontally and can be reimplemented in other languages behind the same SQL contract.
- Valuable prototype material (catalog research, pixel art, guides, the authorisation) was carried over.
