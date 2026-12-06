package main

import (
	"context"
	"errors"
	"net"
	"testing"
)

type fakeResolver struct {
	mx    map[string][]*net.MX
	hosts map[string][]string
	err   error
}

func (f fakeResolver) LookupMX(_ context.Context, name string) ([]*net.MX, error) {
	if f.err != nil {
		return nil, f.err
	}
	if records, ok := f.mx[name]; ok {
		return records, nil
	}
	return nil, &net.DNSError{Err: "no such host", Name: name, IsNotFound: true}
}

func (f fakeResolver) LookupHost(_ context.Context, host string) ([]string, error) {
	if addresses, ok := f.hosts[host]; ok {
		return addresses, nil
	}
	return nil, &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}
}

func TestCheckMailDomain(t *testing.T) {
	r := fakeResolver{
		mx: map[string][]*net.MX{
			"broker.example": {{Host: "mx1.broker.example.", Pref: 10}},
			"nullmx.example": {{Host: ".", Pref: 0}},
		},
		hosts: map[string][]string{"implicit.example": {"192.0.2.1"}},
	}
	cases := map[string]string{
		"broker.example":   statusOK,
		"implicit.example": statusOK,
		"nullmx.example":   statusFailed,
		"gone.example":     statusFailed,
	}
	for domain, want := range cases {
		if got := checkMailDomain(context.Background(), r, domain); got.status != want {
			t.Errorf("%s: got %+v, want %s", domain, got, want)
		}
	}
	temporary := fakeResolver{err: &net.DNSError{Err: "server misbehaving", Name: "x", IsTemporary: true}}
	if got := checkMailDomain(context.Background(), temporary, "x.example"); got.status != statusUnknown {
		t.Errorf("temporary DNS errors are unknown, got %+v", got)
	}
	if got := checkMailDomain(context.Background(), fakeResolver{err: errors.New("boom")}, "y.example"); got.status != statusUnknown {
		t.Errorf("other errors are unknown, got %+v", got)
	}
}

func TestMailDomainAndPausing(t *testing.T) {
	if mailDomain("Privacy@Broker.Example.") != "broker.example" || mailDomain("nope") != "" {
		t.Error("mailDomain")
	}
	failed := result{status: statusFailed}
	if shouldPause("email", failed, 1, 2) || !shouldPause("email", failed, 2, 2) {
		t.Error("pause only after the configured number of failures")
	}
	if shouldPause("assisted", failed, 5, 2) || shouldPause("email", result{status: statusUnknown}, 5, 2) {
		t.Error("never pause assisted brokers or on unknown results")
	}
	if shouldPause("email", failed, 5, 0) {
		t.Error("pauseAfter 0 disables pausing")
	}
	if !shouldUnpause(result{status: statusOK}) || shouldUnpause(result{status: statusUnknown}) {
		t.Error("unpause only on a clear success")
	}
}
