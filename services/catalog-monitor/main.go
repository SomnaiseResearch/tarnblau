// Command catalog-monitor checks the broker catalog against the outside world: whether each privacy mailbox's
// domain still receives mail and whether websites, opt-out forms and sources still answer. Automated brokers whose
// mail domain is gone are paused, so that no request goes into the void, and resumed once mail works again.
package main

import (
	"context"
	"log/slog"
	"net"
	"os"
	"os/signal"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const productToken = "ForgetMeCatalogMonitor"

type config struct {
	databaseURL string
	catalogPath string
	interval    time.Duration
	pauseAfter  int
	httpChecks  bool
	once        bool
	contact     string
	hostDelay   time.Duration
	workers     int
	only        map[string]bool
}

func loadConfig() config {
	return config{
		databaseURL: os.Getenv("DATABASE_URL"),
		catalogPath: env("FM_CATALOG_PATH", "catalog.json"),
		interval:    time.Duration(number("FM_MONITOR_INTERVAL_HOURS", 24)) * time.Hour,
		pauseAfter:  number("FM_MONITOR_PAUSE_AFTER", 2),
		httpChecks:  env("FM_MONITOR_HTTP", "1") == "1",
		once:        env("FM_MONITOR_ONCE", "0") == "1",
		contact:     env("FM_PUBLIC_ORIGIN", "https://github.com/SomnaiseResearch/forget-me"),
		hostDelay:   time.Duration(number("FM_MONITOR_HOST_DELAY_MS", 2000)) * time.Millisecond,
		workers:     number("FM_MONITOR_WORKERS", 8),
		only:        idSet(os.Getenv("FM_MONITOR_BROKERS")),
	}
}

// idSet parses a comma-separated list of broker ids; an empty list means all brokers.
func idSet(value string) map[string]bool {
	ids := map[string]bool{}
	for _, id := range strings.Split(value, ",") {
		if id = strings.TrimSpace(id); id != "" {
			ids[id] = true
		}
	}
	return ids
}

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{ReplaceAttr: tsLogShape})).
		With("service", "catalog-monitor")
	slog.SetDefault(logger)
	cfg := loadConfig()
	if cfg.databaseURL == "" {
		slog.Error("DATABASE_URL must be set")
		os.Exit(1)
	}
	brokers, err := loadCatalog(cfg.catalogPath)
	if err != nil {
		slog.Error("cannot load the catalog", "error", err.Error())
		os.Exit(1)
	}
	if len(cfg.only) > 0 {
		selected := brokers[:0]
		for _, b := range brokers {
			if cfg.only[b.ID] {
				selected = append(selected, b)
			}
		}
		brokers = selected
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := pgxpool.New(ctx, cfg.databaseURL)
	if err != nil {
		slog.Error("cannot connect to the database", "error", err.Error())
		os.Exit(1)
	}
	defer pool.Close()
	st := &store{pool: pool}
	userAgent := productToken + "/0.1 (+" + cfg.contact + ")"
	slog.Info("catalog monitor started", "brokers", len(brokers), "intervalHours", cfg.interval.Hours(), "http", cfg.httpChecks)
	for {
		if err := run(ctx, cfg, st, net.DefaultResolver, newHTTPChecker(userAgent, productToken, 15*time.Second, cfg.hostDelay), brokers); err != nil {
			slog.Error("monitor run failed", "error", err.Error())
		}
		if cfg.once {
			return
		}
		sleep(ctx, cfg.interval)
		if ctx.Err() != nil {
			return
		}
	}
}

type summary struct {
	mu       sync.Mutex
	counts   map[string]int
	paused   []string
	unpaused []string
}

func (s *summary) add(kind, status string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.counts[kind+"_"+status]++
}

func run(ctx context.Context, cfg config, st *store, dns resolver, checker *httpChecker, brokers []broker) error {
	started := time.Now()
	release, ok, err := st.lock(ctx)
	if err != nil {
		return err
	}
	if !ok {
		slog.Info("another monitor run is in progress, skipping")
		return nil
	}
	defer release()
	sum := &summary{counts: map[string]int{}}

	domains := map[string]result{}
	for _, b := range brokers {
		if ctx.Err() != nil {
			break
		}
		if b.Status != "active" || b.Removal.Email == nil || b.Automation != "email" {
			// No automated mail route (any more): a pause this monitor set earlier no longer applies.
			if unpaused, err := st.unpause(ctx, b.ID); err != nil {
				return err
			} else if unpaused {
				sum.unpaused = append(sum.unpaused, b.ID)
			}
			if b.Status != "active" || b.Removal.Email == nil {
				continue
			}
		}
		domain := mailDomain(*b.Removal.Email)
		check, cached := domains[domain]
		if !cached {
			lookup, cancel := context.WithTimeout(ctx, 10*time.Second)
			check = checkMailDomain(lookup, dns, domain)
			cancel()
			domains[domain] = check
		}
		failures, err := st.record(ctx, b.ID, "mx", domain, check)
		if err != nil {
			return err
		}
		sum.add("mx", check.status)
		switch {
		case shouldPause(b.Automation, check, failures, cfg.pauseAfter):
			if paused, err := st.pause(ctx, b.ID, pauseReasonPrefix+"no mail server for "+domain); err != nil {
				return err
			} else if paused {
				sum.paused = append(sum.paused, b.ID)
			}
		case shouldUnpause(check):
			if unpaused, err := st.unpause(ctx, b.ID); err != nil {
				return err
			} else if unpaused {
				sum.unpaused = append(sum.unpaused, b.ID)
			}
		}
	}
	kinds := []string{"mx"}

	if cfg.httpChecks {
		kinds = append(kinds, "http")
		type target struct{ brokerID, url string }
		byOrigin := map[string][]target{}
		for _, b := range brokers {
			if b.Status != "active" {
				continue
			}
			for _, raw := range b.urls() {
				byOrigin[origin(raw)] = append(byOrigin[origin(raw)], target{b.ID, raw})
			}
		}
		origins := make([]string, 0, len(byOrigin))
		for o := range byOrigin {
			origins = append(origins, o)
		}
		sort.Strings(origins)
		queue := make(chan string)
		var wg sync.WaitGroup
		var firstErr error
		var errMu sync.Mutex
		for range max(1, cfg.workers) {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for o := range queue {
					targets := byOrigin[o]
					unique := make([]string, 0, len(targets))
					seen := map[string]bool{}
					for _, t := range targets {
						if !seen[t.url] {
							seen[t.url] = true
							unique = append(unique, t.url)
						}
					}
					results := checker.checkOrigin(ctx, o, unique)
					for _, t := range targets {
						check, done := results[t.url]
						if !done {
							continue
						}
						if _, err := st.record(ctx, t.brokerID, "http", t.url, check); err != nil {
							errMu.Lock()
							firstErr = err
							errMu.Unlock()
						}
						sum.add("http", check.status)
					}
				}
			}()
		}
		for _, o := range origins {
			if ctx.Err() != nil {
				break
			}
			queue <- o
		}
		close(queue)
		wg.Wait()
		if firstErr != nil {
			return firstErr
		}
	}

	if ctx.Err() == nil && len(cfg.only) == 0 {
		if _, err := st.prune(ctx, kinds, started); err != nil {
			return err
		}
	}
	slog.Info("monitor run finished",
		"seconds", int(time.Since(started).Seconds()),
		"counts", sum.counts,
		"paused", strings.Join(sum.paused, ","),
		"resumed", strings.Join(sum.unpaused, ","))
	return nil
}

// tsLogShape matches the log lines of the TypeScript services: time, lower-case level, message.
func tsLogShape(_ []string, attr slog.Attr) slog.Attr {
	switch attr.Key {
	case slog.MessageKey:
		attr.Key = "message"
	case slog.LevelKey:
		attr.Value = slog.StringValue(strings.ToLower(attr.Value.String()))
	case slog.TimeKey:
		attr.Value = slog.StringValue(attr.Value.Time().UTC().Format("2006-01-02T15:04:05.000Z"))
	}
	return attr
}

func env(name, fallback string) string {
	if value := strings.TrimSpace(os.Getenv(name)); value != "" {
		return value
	}
	return fallback
}

func number(name string, fallback int) int {
	value, err := strconv.Atoi(env(name, strconv.Itoa(fallback)))
	if err != nil || value < 0 {
		return fallback
	}
	return value
}
