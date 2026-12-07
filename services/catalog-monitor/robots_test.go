package main

import "testing"

func TestRobotsGroupsAndLongestMatch(t *testing.T) {
	body := `
# comment
User-agent: GoogleBot
Disallow: /

User-agent: *
Disallow: /private
Allow: /private/ok
Disallow: /*.pdf$

User-agent: TarnblauCatalogMonitor
User-agent: other
Disallow: /forms
Allow: /forms/opt-out
`
	named := parseRobots(body, "TarnblauCatalogMonitor")
	for path, want := range map[string]bool{
		"/":                   true,
		"/forms":              false,
		"/forms/contact":      false,
		"/forms/opt-out":      true,
		"/private":            true, // the named group replaces the * group
		"/robots.txt":         true,
		"/forms/opt-out?x=1":  true,
		"/formsanything/else": false,
	} {
		if got := named.allowed(path); got != want {
			t.Errorf("named %q: got %v, want %v", path, got, want)
		}
	}
	wildcard := parseRobots(body, "SomeOtherBot")
	for path, want := range map[string]bool{
		"/private":           false,
		"/private/ok":        true,
		"/private/ok/deeper": true,
		"/docs/policy.pdf":   false,
		"/docs/policy.pdf?x": true,
		"/public":            true,
	} {
		if got := wildcard.allowed(path); got != want {
			t.Errorf("wildcard %q: got %v, want %v", path, got, want)
		}
	}
}

func TestRobotsEdgeCases(t *testing.T) {
	if !parseRobots("", "x").allowed("/anything") {
		t.Error("an empty robots.txt allows everything")
	}
	if !parseRobots("User-agent: *\nDisallow:\n", "x").allowed("/a") {
		t.Error("an empty Disallow allows everything")
	}
	if parseRobots("User-agent: *\nDisallow: /\n", "x").allowed("/a") {
		t.Error("Disallow: / blocks everything")
	}
	if !parseRobots("User-agent: *\nDisallow: /a\nAllow: /a\n", "x").allowed("/a") {
		t.Error("on a tie Allow wins")
	}
	if (robotsRules{denyAll: true}).allowed("/") {
		t.Error("denyAll blocks everything")
	}
	if !matchRobotsPattern("/*/x$", "/a/b/x") || matchRobotsPattern("/*/x$", "/a/x/y") {
		t.Error("wildcard with end anchor")
	}
}
