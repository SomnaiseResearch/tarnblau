package main

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"
)

// httpChecker requests broker pages politely: robots.txt first, one request at a time per host with a pause in
// between, HEAD where the server supports it, and never more than 64 KiB of a body.
type httpChecker struct {
	client    *http.Client
	userAgent string
	token     string
	delay     time.Duration
	mu        sync.Mutex
	robots    map[string]robotsRules
}

func newHTTPChecker(userAgent, token string, timeout, delay time.Duration) *httpChecker {
	client := &http.Client{
		Timeout: timeout,
		CheckRedirect: func(_ *http.Request, via []*http.Request) error {
			if len(via) >= 5 {
				return errors.New("more than five redirects")
			}
			return nil
		},
	}
	return &httpChecker{client: client, userAgent: userAgent, token: token, delay: delay, robots: map[string]robotsRules{}}
}

// checkOrigin checks the URLs of one origin in order and returns a result per URL.
func (c *httpChecker) checkOrigin(ctx context.Context, origin string, urls []string) map[string]result {
	results := make(map[string]result, len(urls))
	rules := c.robotsFor(ctx, origin)
	for _, raw := range urls {
		if ctx.Err() != nil {
			break
		}
		parsed, err := url.Parse(raw)
		if err != nil {
			results[raw] = result{statusFailed, "invalid URL"}
			continue
		}
		if !rules.allowed(parsed.RequestURI()) {
			results[raw] = result{statusSkipped, "robots.txt does not allow this path"}
			continue
		}
		sleep(ctx, c.delay) // robots.txt was the previous request to this host
		results[raw] = c.checkURL(ctx, parsed)
	}
	return results
}

func (c *httpChecker) robotsFor(ctx context.Context, origin string) robotsRules {
	c.mu.Lock()
	rules, ok := c.robots[origin]
	c.mu.Unlock()
	if ok {
		return rules
	}
	rules = c.fetchRobots(ctx, origin)
	c.mu.Lock()
	c.robots[origin] = rules
	c.mu.Unlock()
	return rules
}

// fetchRobots reads robots.txt. A missing file (404, 410 and other client errors) allows everything; 401, 403, 429,
// server errors and network failures are treated as "do not crawl".
func (c *httpChecker) fetchRobots(ctx context.Context, origin string) robotsRules {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/robots.txt", nil)
	if err != nil {
		return robotsRules{denyAll: true}
	}
	request.Header.Set("User-Agent", c.userAgent)
	response, err := c.client.Do(request)
	if err != nil {
		return robotsRules{denyAll: true}
	}
	defer response.Body.Close()
	switch code := response.StatusCode; {
	case code >= 200 && code < 300:
		body, err := io.ReadAll(io.LimitReader(response.Body, 512<<10))
		if err != nil {
			return robotsRules{denyAll: true}
		}
		return parseRobots(string(body), c.token)
	case code == http.StatusUnauthorized || code == http.StatusForbidden || code == http.StatusTooManyRequests:
		return robotsRules{denyAll: true}
	case code >= 400 && code < 500:
		return robotsRules{}
	default:
		return robotsRules{denyAll: true}
	}
}

func (c *httpChecker) checkURL(ctx context.Context, target *url.URL) result {
	response, err := c.do(ctx, http.MethodHead, target)
	// HEAD is only a cheap first look: many servers answer it with 404, 403, 405 or 429 and serve the page to GET.
	// Any error status is confirmed with GET, and only the GET answer counts.
	if err == nil && response.StatusCode >= 400 {
		response.Body.Close()
		response, err = c.do(ctx, http.MethodGet, target)
	}
	if err != nil {
		if notFound(err) {
			return result{statusFailed, "host not found"}
		}
		return result{statusUnknown, "request failed: " + shortError(err)}
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 64<<10))
	code := response.StatusCode
	detail := "HTTP " + strconv.Itoa(code)
	switch {
	case code < 400:
		if final := response.Request.URL; final.Hostname() != target.Hostname() {
			detail += ", redirects to " + final.Hostname()
		}
		return result{statusOK, detail}
	case code == http.StatusNotFound || code == http.StatusGone:
		return result{statusFailed, detail}
	default:
		return result{statusUnknown, detail}
	}
}

func (c *httpChecker) do(ctx context.Context, method string, target *url.URL) (*http.Response, error) {
	request, err := http.NewRequestWithContext(ctx, method, target.String(), nil)
	if err != nil {
		return nil, err
	}
	request.Header.Set("User-Agent", c.userAgent)
	return c.client.Do(request)
}

func shortError(err error) string {
	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		err = urlErr.Err
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "timeout"
	}
	message := err.Error()
	if len(message) > 160 {
		message = message[:160]
	}
	return message
}

func sleep(ctx context.Context, d time.Duration) {
	if d <= 0 {
		return
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
}
