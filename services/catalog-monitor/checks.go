package main

import (
	"context"
	"errors"
	"net"
	"strings"
)

// Check results. Only "failed" counts towards pausing a broker; "unknown" covers temporary or ambiguous
// outcomes (DNS timeouts, 5xx, bot walls) and "skipped" targets that robots.txt does not allow.
const (
	statusOK      = "ok"
	statusFailed  = "failed"
	statusUnknown = "unknown"
	statusSkipped = "skipped"
)

type result struct {
	status string
	detail string
}

type resolver interface {
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupHost(ctx context.Context, host string) ([]string, error)
}

// checkMailDomain tells whether a domain can receive mail: MX records, or an address record as the implicit MX of
// RFC 5321. A null MX (RFC 7505) or a domain without either fails.
func checkMailDomain(ctx context.Context, r resolver, domain string) result {
	records, err := r.LookupMX(ctx, domain)
	if err == nil && len(records) > 0 {
		if len(records) == 1 && (records[0].Host == "." || records[0].Host == "") {
			return result{statusFailed, "the domain publishes a null MX and accepts no mail"}
		}
		return result{statusOK, "MX " + strings.TrimSuffix(records[0].Host, ".")}
	}
	if err != nil && !notFound(err) {
		return result{statusUnknown, "DNS lookup failed: " + err.Error()}
	}
	addresses, err := r.LookupHost(ctx, domain)
	if err == nil && len(addresses) > 0 {
		return result{statusOK, "no MX, mail goes to the address record"}
	}
	if err != nil && !notFound(err) {
		return result{statusUnknown, "DNS lookup failed: " + err.Error()}
	}
	return result{statusFailed, "no mail server: neither MX nor address records"}
}

func notFound(err error) bool {
	var dnsErr *net.DNSError
	return errors.As(err, &dnsErr) && dnsErr.IsNotFound
}

// mailDomain returns the lower-case domain of an e-mail address.
func mailDomain(address string) string {
	at := strings.LastIndexByte(address, '@')
	if at < 0 {
		return ""
	}
	return strings.ToLower(strings.TrimSuffix(address[at+1:], "."))
}

// Pausing rules. The monitor pauses an automated broker only after repeated definitive failures, never touches an
// override an operator set, and lifts only the pauses it created itself.
const pauseReasonPrefix = "catalog-monitor: "

func shouldPause(automation string, check result, consecutiveFailures, pauseAfter int) bool {
	return automation == "email" && check.status == statusFailed && pauseAfter > 0 && consecutiveFailures >= pauseAfter
}

func shouldUnpause(check result) bool {
	return check.status == statusOK
}
