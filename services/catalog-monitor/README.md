# Tarnblau catalog monitor

Checks the broker catalog against the outside world once a day:

- **Mail domains:** does the domain of each privacy mailbox have a mail server (MX records, or an address record as the
  implicit MX)? A null MX or a missing domain fails.
- **Pages:** do the website, the opt-out form and every source URL still answer? `robots.txt` is read first
  (RFC 9309), one request runs at a time per host, `HEAD` is used where possible (an error
  answer to it is confirmed with `GET`, since many servers send 404 or 429 to `HEAD` alone) and never more than 64 KiB
  is read.

Results land in the `catalog_checks` table. An automated broker whose mail domain fails `TB_MONITOR_PAUSE_AFTER` runs in
a row is paused through `broker_overrides` and resumed when mail works again; operator decisions are never changed.
The operator console lists paused brokers and failing checks. Background: [ADR 5](../../docs/adr/0005-go-catalog-monitor.md).

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `DATABASE_URL` | | Postgres connection |
| `TB_CATALOG_PATH` | `catalog.json` (`/app/catalog.json` in the image) | Catalog bundle from `packages/catalog/generated` |
| `TB_MONITOR_INTERVAL_HOURS` | `24` | Hours between runs |
| `TB_MONITOR_PAUSE_AFTER` | `2` | Failed mail checks in a row before pausing, 0 disables pausing |
| `TB_MONITOR_HTTP` | `1` | `0` checks DNS only |
| `TB_MONITOR_BROKERS` | | Comma-separated broker ids to check only those |
| `TB_MONITOR_ONCE` | `0` | `1` runs once and exits |
| `TB_MONITOR_HOST_DELAY_MS`, `TB_MONITOR_WORKERS` | `2000`, `8` | Pause between requests to one host, hosts checked in parallel |
| `TB_PUBLIC_ORIGIN` | | Contact URL in the user agent `TarnblauCatalogMonitor/0.1 (+...)` |

## Development

```console
go test ./...
go vet ./...
docker build -f services/catalog-monitor/Dockerfile .   # from the repository root; runs vet and tests
```
