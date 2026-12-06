package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestHTTPCheckerHonoursRobotsAndClassifies(t *testing.T) {
	var hits []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits = append(hits, r.Method+" "+r.URL.Path)
		if r.Header.Get("User-Agent") != "TestAgent/1.0" {
			t.Errorf("missing user agent on %s", r.URL.Path)
		}
		switch r.URL.Path {
		case "/robots.txt":
			_, _ = w.Write([]byte("User-agent: *\nDisallow: /secret\n"))
		case "/privacy":
			w.WriteHeader(http.StatusOK)
		case "/head-not-allowed":
			if r.Method == http.MethodHead {
				w.WriteHeader(http.StatusMethodNotAllowed)
				return
			}
			w.WriteHeader(http.StatusOK)
		case "/moved":
			http.Redirect(w, r, "/privacy", http.StatusMovedPermanently)
		case "/busy":
			w.WriteHeader(http.StatusServiceUnavailable)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()

	checker := newHTTPChecker("TestAgent/1.0", "TestAgent", 5*time.Second, 0)
	urls := []string{"/privacy", "/head-not-allowed", "/moved", "/gone", "/busy", "/secret/form"}
	for i := range urls {
		urls[i] = server.URL + urls[i]
	}
	results := checker.checkOrigin(context.Background(), server.URL, urls)
	want := map[string]string{
		"/privacy":          statusOK,
		"/head-not-allowed": statusOK,
		"/moved":            statusOK,
		"/gone":             statusFailed,
		"/busy":             statusUnknown,
		"/secret/form":      statusSkipped,
	}
	for path, status := range want {
		if got := results[server.URL+path]; got.status != status {
			t.Errorf("%s: got %+v, want %s", path, got, status)
		}
	}
	for _, hit := range hits {
		if hit == "HEAD /secret/form" || hit == "GET /secret/form" {
			t.Error("requested a path that robots.txt disallows")
		}
	}
}

func TestRobotsFetchFailuresBlockCrawling(t *testing.T) {
	forbidden := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
	}))
	defer forbidden.Close()
	missing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	defer missing.Close()
	checker := newHTTPChecker("TestAgent/1.0", "TestAgent", 5*time.Second, 0)
	if checker.fetchRobots(context.Background(), forbidden.URL).allowed("/x") {
		t.Error("a 403 on robots.txt must block crawling")
	}
	if !checker.fetchRobots(context.Background(), missing.URL).allowed("/x") {
		t.Error("a missing robots.txt allows crawling")
	}
}
