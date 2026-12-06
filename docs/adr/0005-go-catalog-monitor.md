# 5. A Go service monitors the broker catalog

Date: 2026-12-06 · Status: accepted

## Context

The catalog is checked by people and agents, but brokers change mailboxes, move domains and remove forms between
checks. A request sent to a domain that no longer receives mail bounces, and nobody notices until a person reads the
bounce.

## Decision

`services/catalog-monitor` checks every active broker once a day: DNS for the privacy mail domain (MX, the implicit
address record, null MX) and HTTP for the website, the opt-out form and every source, after reading `robots.txt`
(RFC 9309; an unreadable `robots.txt` means "do not crawl"). Results go into `catalog_checks`. An automated broker whose
mail domain fails repeatedly is paused through `broker_overrides`; the monitor lifts only the pauses it created and
never overrides an operator.

It is written in Go: concurrent network checks with the standard library (`net`, `net/http`), one dependency for
Postgres (pgx), and a static binary in a distroless image. It shares nothing with the TypeScript services but the
catalog bundle and two tables.

## Consequences

Dead mail routes stop receiving requests within two days without operator action, and broken pages surface in the
operator console as catalog corrections to make. The first run already found a broker whose domain no longer exists.
The monitor needs internet access and identifies itself with a user agent that points to the operator's site.
